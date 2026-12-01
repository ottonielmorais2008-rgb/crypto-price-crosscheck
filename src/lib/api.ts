import { demoRecommendation, refusedRecommendation } from "./fallback.js";
import { createGeminiClient, getGeminiApiKey, getModelId, getPythApiKey, type EnvMap, type LlmClient } from "./gemini.js";
import { cors, methodOf, readJsonBody, tooLarge, type HttpRequest, type HttpResponse } from "./http.js";
import { evaluateQuotes, type Evaluation } from "./math.js";
import { buildUserPrompt, RECOMMEND_SYSTEM, RETRY_SYSTEM } from "./prompts.js";
import { allow, clientIp } from "./rate-limit.js";
import { parseCheckInput, parseRecommendation, type CheckResult, type RunMode } from "./schemas.js";
import { fetchAllSources, type FetchFn } from "./sources.js";
import { getToken, type Token } from "./tokens.js";

export const CHECK_LIMIT = 10;
export const CHECK_WINDOW_MS = 60_000;

export interface CheckDeps {
  env?: EnvMap;
  client?: LlmClient;
  fetchFn?: FetchFn;
  now?: number;
  quotes?: Awaited<ReturnType<typeof fetchAllSources>>;
}

export function resolveMode(
  requested: unknown,
  hasKey: boolean,
): { mode: Exclude<RunMode, never>; notice?: string; useMock: boolean } {
  if (requested === "demo") {
    return { mode: "demo", useMock: true, notice: "Demo mode used a local comment, not the live model." };
  }
  if (requested === "live" || requested == null || requested === "") {
    if (!hasKey) {
      return {
        mode: "demo",
        useMock: true,
        notice: "No API key is configured, so this comment used the built-in wording.",
      };
    }
    return { mode: "live", useMock: false };
  }
  return { mode: "demo", useMock: true, notice: "Unknown mode; falling back to the built-in wording." };
}

function extractJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function completeRecommendation(
  client: LlmClient,
  evaluation: Evaluation,
  token: Token,
  thresholdPct: number,
): Promise<ReturnType<typeof demoRecommendation>> {
  const user = buildUserPrompt(evaluation, token, thresholdPct);
  const first = await client.complete({ system: RECOMMEND_SYSTEM, user });
  const parsed = parseRecommendation(extractJson(first));
  if (parsed.ok) return parsed.value;
  const retry = await client.complete({ system: RETRY_SYSTEM, user });
  const second = parseRecommendation(extractJson(retry));
  if (second.ok) return second.value;
  throw new Error("The model response did not match the expected shape.");
}

function buildResult(
  token: Token,
  evaluation: Evaluation,
  thresholdPct: number,
  staleMs: number,
  now: number,
  recommendation: CheckResult["recommendation"],
): CheckResult {
  return {
    token: { id: token.id, symbol: token.symbol, name: token.name },
    checkedAt: new Date(now).toISOString(),
    thresholdPct,
    staleMs,
    medianUsd: evaluation.medianUsd,
    spreadPct: evaluation.spreadPct,
    freshCount: evaluation.freshCount,
    agree: evaluation.agree,
    reasons: evaluation.reasons,
    quotes: evaluation.quotes,
    recommendation,
  };
}

export async function executeCheck(
  input: unknown,
  deps: CheckDeps = {},
): Promise<{ ok: true; result: CheckResult } | { ok: false; status: number; error: string }> {
  const parsed = parseCheckInput(input);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };

  const token = getToken(parsed.value.tokenId);
  if (!token) return { ok: false, status: 400, error: "Unknown token." };

  const now = deps.now ?? Date.now();
  const env = deps.env ?? process.env;
  const apiKey = getGeminiApiKey(env);
  const resolved = resolveMode(parsed.value.mode, Boolean(apiKey));
  const thresholdPct = parsed.value.thresholdPct ?? 0.5;
  const staleMs = parsed.value.staleMs ?? 180_000;

  const raw = deps.quotes ?? (await fetchAllSources(token, { fetchFn: deps.fetchFn, now, pythApiKey: getPythApiKey(env) }));
  const evaluation = evaluateQuotes(raw, { thresholdPct, staleMs, now });

  if (!evaluation.agree) {
    const refused = refusedRecommendation(evaluation);
    return {
      ok: true,
      result: buildResult(token, evaluation, thresholdPct, staleMs, now, {
        allowed: false,
        mode: "refused",
        headline: refused.headline,
        detail: refused.detail,
      }),
    };
  }

  if (resolved.useMock) {
    const demo = demoRecommendation(evaluation, token, thresholdPct);
    return {
      ok: true,
      result: buildResult(token, evaluation, thresholdPct, staleMs, now, {
        allowed: true,
        mode: "demo",
        headline: demo.headline,
        detail: demo.detail,
        notice: resolved.notice,
      }),
    };
  }

  const client = deps.client ?? createGeminiClient(apiKey!, getModelId(env));
  try {
    const model = await completeRecommendation(client, evaluation, token, thresholdPct);
    return {
      ok: true,
      result: buildResult(token, evaluation, thresholdPct, staleMs, now, {
        allowed: true,
        mode: "live",
        headline: model.headline,
        detail: model.detail,
      }),
    };
  } catch {
    const demo = demoRecommendation(evaluation, token, thresholdPct);
    return {
      ok: true,
      result: buildResult(token, evaluation, thresholdPct, staleMs, now, {
        allowed: true,
        mode: "demo",
        headline: demo.headline,
        detail: demo.detail,
        notice: "The live model failed, so this comment used the built-in wording instead.",
      }),
    };
  }
}

export async function handleCheckHttp(req: HttpRequest, res: HttpResponse, deps: CheckDeps = {}): Promise<void> {
  cors(res);
  if (methodOf(req) === "OPTIONS") {
    res.status(204).json(null);
    return;
  }
  if (methodOf(req) !== "POST") {
    res.status(405).json({ error: "Use POST." });
    return;
  }
  if (tooLarge(req)) {
    res.status(413).json({ error: "The request is too large." });
    return;
  }
  const body = readJsonBody(req);
  if (!body.ok) {
    res.status(400).json({ error: body.error });
    return;
  }
  const ip = clientIp(req.headers ?? {}, req.socket?.remoteAddress ?? "unknown");
  if (!allow(`check:${ip}`, CHECK_LIMIT, CHECK_WINDOW_MS, deps.now ?? Date.now())) {
    res.status(429).json({ error: "Too many checks. Please wait a moment and try again." });
    return;
  }
  const result = await executeCheck(body.value, deps);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(200).json(result.result);
}
