import { z } from "zod";
import { DEFAULT_TOKEN_ID, getToken, TOKENS } from "./tokens.js";

export const DEFAULT_THRESHOLD_PCT = 0.5;
export const MIN_THRESHOLD_PCT = 0.05;
export const MAX_THRESHOLD_PCT = 5;
export const DEFAULT_STALE_MS = 180_000;
export const MIN_STALE_MS = 15_000;
export const MAX_STALE_MS = 15 * 60_000;

export const SOURCE_IDS = ["coingecko", "pyth", "coinbase"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const SOURCE_LABELS: Record<SourceId, string> = {
  coingecko: "CoinGecko",
  pyth: "Pyth Hermes",
  coinbase: "Coinbase",
};

export const RUN_MODES = ["live", "demo"] as const;
export type RunMode = (typeof RUN_MODES)[number];

export const QUOTE_STATUSES = ["ok", "stale", "error"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const checkInputSchema = z.object({
  tokenId: z
    .string()
    .trim()
    .min(1)
    .transform((value) => value.toLowerCase())
    .refine((value) => Boolean(getToken(value)), {
      message: `Unknown token. Use one of: ${TOKENS.map((token) => token.id).join(", ")}.`,
    }),
  thresholdPct: z.number().finite().min(MIN_THRESHOLD_PCT).max(MAX_THRESHOLD_PCT).optional(),
  staleMs: z.number().finite().min(MIN_STALE_MS).max(MAX_STALE_MS).optional(),
  mode: z.enum(RUN_MODES).optional(),
});

export type CheckInput = z.infer<typeof checkInputSchema>;

export const recommendationSchema = z.object({
  headline: z.string().trim().min(1).max(160),
  detail: z.string().trim().min(1).max(800),
});

export type ModelRecommendation = z.infer<typeof recommendationSchema>;

export const quoteSchema = z.object({
  id: z.enum(SOURCE_IDS),
  label: z.string(),
  status: z.enum(QUOTE_STATUSES),
  price: z.number().finite().positive().optional(),
  timestamp: z.number().int().nonnegative().optional(),
  ageMs: z.number().finite().nonnegative().optional(),
  deviationPct: z.number().finite().optional(),
  error: z.string().optional(),
  via: z.string().optional(),
});

export type Quote = z.infer<typeof quoteSchema>;

export const checkResultSchema = z.object({
  token: z.object({
    id: z.string(),
    symbol: z.string(),
    name: z.string(),
  }),
  checkedAt: z.string(),
  thresholdPct: z.number(),
  staleMs: z.number(),
  medianUsd: z.number().finite().positive().nullable(),
  spreadPct: z.number().finite().nonnegative().nullable(),
  freshCount: z.number().int().nonnegative(),
  agree: z.boolean(),
  reasons: z.array(z.string()),
  quotes: z.array(quoteSchema),
  recommendation: z.object({
    allowed: z.boolean(),
    mode: z.enum(["live", "demo", "refused"]),
    headline: z.string(),
    detail: z.string(),
    notice: z.string().optional(),
  }),
});

export type CheckResult = z.infer<typeof checkResultSchema>;

export function parseCheckInput(input: unknown): { ok: true; value: Required<Pick<CheckInput, "tokenId">> & CheckInput } | { ok: false; error: string } {
  const parsed = checkInputSchema.safeParse(input ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message ?? "Invalid request." };
  }
  return {
    ok: true,
    value: {
      tokenId: parsed.data.tokenId || DEFAULT_TOKEN_ID,
      thresholdPct: parsed.data.thresholdPct ?? DEFAULT_THRESHOLD_PCT,
      staleMs: parsed.data.staleMs ?? DEFAULT_STALE_MS,
      mode: parsed.data.mode,
    },
  };
}

export function parseRecommendation(input: unknown): { ok: true; value: ModelRecommendation } | { ok: false; error: string } {
  const parsed = recommendationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The model response did not match the expected shape." };
  return { ok: true, value: parsed.data };
}
