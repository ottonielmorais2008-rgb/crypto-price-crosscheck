// src/lib/fallback.ts
function formatUsd(value) {
  const abs = Math.abs(value);
  const digits = abs >= 1e3 ? 2 : abs >= 1 ? 4 : 6;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits
  }).format(value);
}
function formatPct(value) {
  return `${value.toFixed(2)}%`;
}
function demoRecommendation(evaluation, token, thresholdPct) {
  const mid = evaluation.medianUsd != null ? formatUsd(evaluation.medianUsd) : "unavailable";
  const spread = evaluation.spreadPct != null ? formatPct(evaluation.spreadPct) : "n/a";
  return {
    headline: `${token.symbol} quotes agree within ${spread}.`,
    detail: `The ${evaluation.freshCount} fresh sources sit within ${formatPct(thresholdPct)} of each other. The median USD price is ${mid}, and the spread is ${spread}. This is a consistency check, not trading advice.`
  };
}
function refusedRecommendation(evaluation) {
  const why = evaluation.reasons.length > 0 ? evaluation.reasons.join(" ") : "The sources did not fully agree.";
  return {
    headline: "No recommendation: the sources do not agree.",
    detail: `${why} The model is only asked for a comment when every source is fresh and the spread is within the threshold. This is a consistency check, not trading advice.`
  };
}

// src/lib/gemini.ts
var DEFAULT_MODEL = "gemini-3.5-flash-lite";
function getGeminiApiKey(env = process.env) {
  const key = env.GEMINI_API_KEY ?? env.GOOGLE_GENERATIVE_AI_API_KEY ?? env.GOOGLE_API_KEY;
  if (!key || !key.trim()) return void 0;
  return key.trim();
}
function getPythApiKey(env = process.env) {
  const key = env.PYTH_API_KEY;
  if (!key || !key.trim()) return void 0;
  return key.trim();
}
function getModelId(env = process.env) {
  return env.GOOGLE_MODEL?.trim() || DEFAULT_MODEL;
}
function createGeminiClient(apiKey, model, fetchFn = fetch) {
  return {
    async complete({ system, user }) {
      return callGemini({ system, user, model, apiKey, fetchFn });
    }
  };
}
async function callGemini(options) {
  const fetchFn = options.fetchFn ?? fetch;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;
  const response = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": options.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: options.system }] },
      contents: [{ role: "user", parts: [{ text: options.user }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 512,
        responseMimeType: "application/json"
      }
    })
  });
  if (!response.ok) throw new Error("The model service is unavailable right now.");
  const payload = await response.json();
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!text) throw new Error("The model returned an empty response.");
  return text;
}

// src/lib/http.ts
var MAX_BODY_BYTES = 8e3;
function methodOf(req) {
  return (req.method ?? "GET").toUpperCase();
}
function header(req, name) {
  const value = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}
function byteLength(value) {
  return new TextEncoder().encode(value).length;
}
function tooLarge(req, max = MAX_BODY_BYTES) {
  const length = header(req, "content-length");
  if (length && Number(length) > max) return true;
  if (typeof req.body === "string" && byteLength(req.body) > max) return true;
  return false;
}
function readJsonBody(req) {
  if (req.body == null || req.body === "") {
    return { ok: false, error: "Invalid JSON body." };
  }
  if (typeof req.body === "string") {
    try {
      return { ok: true, value: JSON.parse(req.body) };
    } catch {
      return { ok: false, error: "Invalid JSON body." };
    }
  }
  return { ok: true, value: req.body };
}
function cors(res) {
  res.setHeader?.("Access-Control-Allow-Origin", "*");
  res.setHeader?.("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader?.("Access-Control-Allow-Headers", "Content-Type");
}

// src/lib/math.ts
function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const even = sorted.length % 2 === 0;
  if (even) return (sorted[mid - 1] + sorted[mid]) / 2;
  return sorted[mid];
}
function deviationPct(price, reference) {
  if (reference === 0) return 0;
  return (price - reference) / reference * 100;
}
function spreadPct(prices) {
  if (prices.length < 2) return null;
  const mid = median(prices);
  if (mid == null || mid === 0) return null;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return (max - min) / mid * 100;
}
function ageMs(timestamp, now) {
  return Math.max(0, now - timestamp);
}
function isFinitePositive(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
function formatPct2(value) {
  return `${value.toFixed(2)}%`;
}
function formatAge(ms) {
  if (ms < 1e3) return `${Math.round(ms)}ms`;
  if (ms < 6e4) return `${(ms / 1e3).toFixed(1)}s`;
  if (ms < 36e5) return `${(ms / 6e4).toFixed(1)}m`;
  return `${(ms / 36e5).toFixed(1)}h`;
}
function evaluateQuotes(raw, options) {
  const now = options.now ?? Date.now();
  const priced = raw.filter((quote) => isFinitePositive(quote.price) && !quote.error);
  const prices = priced.map((quote) => quote.price);
  const mid = median(prices);
  const spread = spreadPct(prices);
  const quotes = raw.map((quote) => {
    const hasPrice = isFinitePositive(quote.price);
    const timestamp = typeof quote.timestamp === "number" && Number.isFinite(quote.timestamp) ? quote.timestamp : void 0;
    const age = timestamp != null ? ageMs(timestamp, now) : void 0;
    const stale = hasPrice && age != null && age > options.staleMs;
    let status = "ok";
    let error = quote.error;
    if (!hasPrice) {
      status = "error";
      error = error ?? "No price was returned.";
    } else if (stale) {
      status = "stale";
    }
    return {
      id: quote.id,
      label: quote.label,
      status,
      price: hasPrice ? quote.price : void 0,
      timestamp,
      ageMs: age,
      deviationPct: hasPrice && mid != null ? deviationPct(quote.price, mid) : void 0,
      error,
      via: quote.via
    };
  });
  const freshCount = quotes.filter((quote) => quote.status === "ok").length;
  const reasons = [];
  for (const quote of quotes) {
    if (quote.status === "error") {
      reasons.push(`${quote.label} failed: ${quote.error ?? "No price was returned."}`);
    } else if (quote.status === "stale") {
      const limit = formatAge(options.staleMs);
      const age = quote.ageMs != null ? formatAge(quote.ageMs) : "an unknown age";
      reasons.push(`${quote.label} is stale (${age}, limit ${limit}).`);
    }
  }
  if (spread != null && spread > options.thresholdPct) {
    reasons.push(`The spread is ${formatPct2(spread)}, above the ${formatPct2(options.thresholdPct)} threshold.`);
  }
  if (freshCount < 3 && !quotes.some((quote) => quote.status !== "ok")) {
    reasons.push(`Only ${freshCount} of 3 sources returned a fresh price.`);
  }
  const agree = freshCount === 3 && (spread == null || spread <= options.thresholdPct) && reasons.length === 0;
  return {
    quotes,
    medianUsd: mid,
    spreadPct: spread,
    freshCount,
    agree,
    reasons
  };
}

// src/lib/prompts.ts
var RECOMMEND_SYSTEM = `You comment on whether public USD price sources agree with each other.
You are not a financial adviser. Never tell the user to buy, sell, hold, enter, exit or size a trade.
Do not predict future prices. Do not mention wallets, exchanges as places to trade, or investment strategy.
Return JSON only, with two fields:
- headline: a short sentence, at most 80 characters, about consistency of the quotes
- detail: two or three short sentences that refer to the median price, the spread and the evidence table. Repeat that this is a consistency check, not trading advice.
Only write a recommendation when the sources agree, which they will in the prompt you receive.`;
var RETRY_SYSTEM = `${RECOMMEND_SYSTEM}
Your previous reply was not valid JSON in the required shape. Reply again with only {"headline":"...","detail":"..."}.`;
function buildUserPrompt(evaluation, token, thresholdPct) {
  const rows = evaluation.quotes.map((quote) => {
    const price = quote.price != null ? quote.price.toFixed(6) : "n/a";
    const dev = quote.deviationPct != null ? `${quote.deviationPct.toFixed(3)}%` : "n/a";
    const via = quote.via ? ` via ${quote.via}` : "";
    return `- ${quote.label}${via}: status=${quote.status}, price=${price}, deviation=${dev}`;
  }).join("\n");
  return [
    `Token: ${token.name} (${token.symbol}) priced in USD.`,
    `The three sources agree.`,
    `Median USD price: ${evaluation.medianUsd?.toFixed(6) ?? "n/a"}.`,
    `Spread: ${evaluation.spreadPct?.toFixed(3) ?? "n/a"}%. Threshold: ${thresholdPct.toFixed(3)}%.`,
    "Evidence:",
    rows
  ].join("\n");
}

// src/lib/rate-limit.ts
var hits = /* @__PURE__ */ new Map();
function allow(key, limit = 20, windowMs = 6e4, now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5e3) hits.clear();
  return true;
}
function clientIp(headers, fallback = "unknown") {
  const forwarded = headers["x-forwarded-for"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (value && value.trim()) return value.split(",")[0].trim();
  const real = headers["x-real-ip"];
  const realValue = Array.isArray(real) ? real[0] : real;
  if (realValue && realValue.trim()) return realValue.trim();
  return fallback;
}

// src/lib/schemas.ts
import { z } from "zod";

// src/lib/tokens.ts
var TOKENS = [
  {
    id: "btc",
    symbol: "BTC",
    name: "Bitcoin",
    coingeckoId: "bitcoin",
    coinbaseProduct: "BTC-USD",
    pythId: "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
    bitstampPair: "btcusd",
    krakenPair: "XBTUSD"
  },
  {
    id: "eth",
    symbol: "ETH",
    name: "Ethereum",
    coingeckoId: "ethereum",
    coinbaseProduct: "ETH-USD",
    pythId: "0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
    bitstampPair: "ethusd",
    krakenPair: "ETHUSD"
  },
  {
    id: "sol",
    symbol: "SOL",
    name: "Solana",
    coingeckoId: "solana",
    coinbaseProduct: "SOL-USD",
    pythId: "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    bitstampPair: "solusd",
    krakenPair: "SOLUSD"
  },
  {
    id: "xrp",
    symbol: "XRP",
    name: "XRP",
    coingeckoId: "ripple",
    coinbaseProduct: "XRP-USD",
    pythId: "0xec5d399846a9209f3fe5881d70aae9268c94339ff9817e8d18ff19fa05eea1c8",
    bitstampPair: "xrpusd",
    krakenPair: "XRPUSD"
  },
  {
    id: "ada",
    symbol: "ADA",
    name: "Cardano",
    coingeckoId: "cardano",
    coinbaseProduct: "ADA-USD",
    pythId: "0x2a01deaec9e51a579277b34b122399984d0bbf57e2458a7e42fecd2829867a0d",
    bitstampPair: "adausd",
    krakenPair: "ADAUSD"
  },
  {
    id: "link",
    symbol: "LINK",
    name: "Chainlink",
    coingeckoId: "chainlink",
    coinbaseProduct: "LINK-USD",
    pythId: "0x8ac0c70fff57e9aefdf5edf44b51d62c2d433653cbb2cf5cc06bb115af04d221",
    bitstampPair: "linkusd",
    krakenPair: "LINKUSD"
  },
  {
    id: "doge",
    symbol: "DOGE",
    name: "Dogecoin",
    coingeckoId: "dogecoin",
    coinbaseProduct: "DOGE-USD",
    pythId: "0xdcef50dd0a4cd2dcc17e45df1676dcb336a11a61c69df7a0299b0150c672d25c",
    bitstampPair: "dogeusd",
    krakenPair: "DOGEUSD"
  },
  {
    id: "ltc",
    symbol: "LTC",
    name: "Litecoin",
    coingeckoId: "litecoin",
    coinbaseProduct: "LTC-USD",
    pythId: "0x6e3f3fa8253588df9326580180233eb791e03b443a3ba7a1d892e73874e19a54",
    bitstampPair: "ltcusd",
    krakenPair: "LTCUSD"
  },
  {
    id: "avax",
    symbol: "AVAX",
    name: "Avalanche",
    coingeckoId: "avalanche-2",
    coinbaseProduct: "AVAX-USD",
    pythId: "0x93da3352f9f1d105fdfe4971cfa80e9dd777bfc5d0f683ebb6e1294b92137bb7",
    bitstampPair: "avaxusd",
    krakenPair: "AVAXUSD"
  },
  {
    id: "sui",
    symbol: "SUI",
    name: "Sui",
    coingeckoId: "sui",
    coinbaseProduct: "SUI-USD",
    pythId: "0x23d7315113f5b1d3ba7a83604c44b94d79f4fd69af77f804fc7f920a6dc65744",
    krakenPair: "SUIUSD"
  }
];
var DEFAULT_TOKEN_ID = "btc";
function getToken(id) {
  return TOKENS.find((token) => token.id === id);
}

// src/lib/schemas.ts
var DEFAULT_THRESHOLD_PCT = 0.5;
var MIN_THRESHOLD_PCT = 0.05;
var MAX_THRESHOLD_PCT = 5;
var DEFAULT_STALE_MS = 18e4;
var MIN_STALE_MS = 15e3;
var MAX_STALE_MS = 15 * 6e4;
var SOURCE_IDS = ["coingecko", "pyth", "coinbase"];
var SOURCE_LABELS = {
  coingecko: "CoinGecko",
  pyth: "Pyth Hermes",
  coinbase: "Coinbase"
};
var RUN_MODES = ["live", "demo"];
var QUOTE_STATUSES = ["ok", "stale", "error"];
var checkInputSchema = z.object({
  tokenId: z.string().trim().min(1).transform((value) => value.toLowerCase()).refine((value) => Boolean(getToken(value)), {
    message: `Unknown token. Use one of: ${TOKENS.map((token) => token.id).join(", ")}.`
  }),
  thresholdPct: z.number().finite().min(MIN_THRESHOLD_PCT).max(MAX_THRESHOLD_PCT).optional(),
  staleMs: z.number().finite().min(MIN_STALE_MS).max(MAX_STALE_MS).optional(),
  mode: z.enum(RUN_MODES).optional()
});
var recommendationSchema = z.object({
  headline: z.string().trim().min(1).max(160),
  detail: z.string().trim().min(1).max(800)
});
var quoteSchema = z.object({
  id: z.enum(SOURCE_IDS),
  label: z.string(),
  status: z.enum(QUOTE_STATUSES),
  price: z.number().finite().positive().optional(),
  timestamp: z.number().int().nonnegative().optional(),
  ageMs: z.number().finite().nonnegative().optional(),
  deviationPct: z.number().finite().optional(),
  error: z.string().optional(),
  via: z.string().optional()
});
var checkResultSchema = z.object({
  token: z.object({
    id: z.string(),
    symbol: z.string(),
    name: z.string()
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
    notice: z.string().optional()
  })
});
function parseCheckInput(input) {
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
      mode: parsed.data.mode
    }
  };
}
function parseRecommendation(input) {
  const parsed = recommendationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The model response did not match the expected shape." };
  return { ok: true, value: parsed.data };
}

// src/lib/sources.ts
var SOURCE_TIMEOUT_MS = 8e3;
var USER_AGENT = "CryptoPriceCrosscheck/1.0 (https://github.com/ottonielmorais2008-rgb/crypto-price-crosscheck)";
var HERMES_LATEST = "https://hermes.pyth.network/v2/updates/price/latest";
function abortable(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}
async function getJson(fetchFn, url, timeoutMs, init = {}) {
  const { signal, cancel } = abortable(timeoutMs);
  try {
    const response = await fetchFn(url, {
      ...init,
      signal,
      headers: {
        accept: "application/json",
        "user-agent": USER_AGENT,
        ...init.headers ?? {}
      }
    });
    const text = await response.text();
    let json = text;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: response.status, json, headers: response.headers };
  } finally {
    cancel();
  }
}
function fail(id, error, via) {
  return { id, label: SOURCE_LABELS[id], error, via };
}
function ok(id, price, timestamp, via, label = SOURCE_LABELS[id]) {
  return { id, label, price, timestamp, via };
}
function headerTime(headers, fallback) {
  const raw = headers.get("date") ?? headers.get("Date");
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function asNumber(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return void 0;
}
async function fetchCoinGecko(token, deps = {}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(token.coingeckoId)}&vs_currencies=usd&include_last_updated_at=true`;
  try {
    const { status, json } = await getJson(fetchFn, url, timeoutMs);
    if (status === 429) return fail("coingecko", "CoinGecko rate-limited the request.");
    if (status < 200 || status >= 300) return fail("coingecko", `CoinGecko returned HTTP ${status}.`);
    const row = json[token.coingeckoId];
    const price = asNumber(row?.usd);
    if (price == null) return fail("coingecko", "CoinGecko did not return a USD price.");
    const updated = asNumber(row?.last_updated_at);
    const timestamp = updated != null ? Math.round(updated * 1e3) : deps.now ?? Date.now();
    return ok("coingecko", price, timestamp);
  } catch (error) {
    const message = error instanceof Error && error.name === "AbortError" ? "CoinGecko timed out." : "CoinGecko could not be reached.";
    return fail("coingecko", message);
  }
}
function parseHermes(json, token) {
  const parsed = json?.parsed;
  if (!Array.isArray(parsed) || parsed.length === 0) return { error: "Pyth Hermes did not return a parsed price." };
  const want = token.pythId.replace(/^0x/, "").toLowerCase();
  const row = parsed.find((item) => (item.id ?? "").replace(/^0x/, "").toLowerCase() === want) ?? parsed[0];
  const rawPrice = asNumber(row?.price?.price);
  const expo = typeof row?.price?.expo === "number" ? row.price.expo : Number(row?.price?.expo);
  const published = asNumber(row?.price?.publish_time);
  if (rawPrice == null || !Number.isFinite(expo) || published == null) {
    return { error: "Pyth Hermes returned an incomplete price." };
  }
  const price = rawPrice * 10 ** expo;
  if (!(price > 0)) return { error: "Pyth Hermes returned a non-positive price." };
  return { price, timestamp: Math.round(published * 1e3) };
}
async function fetchBitstamp(token, deps) {
  const pair = token.bitstampPair;
  if (!pair) return fail("pyth", "No Bitstamp pair is configured for this token.", "bitstamp-fallback");
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://www.bitstamp.net/api/v2/ticker/${encodeURIComponent(pair)}/`;
  const { status, json } = await getJson(fetchFn, url, timeoutMs);
  if (status < 200 || status >= 300) return fail("pyth", `Bitstamp returned HTTP ${status}.`, "bitstamp-fallback");
  const price = asNumber(json.last);
  const stamp = asNumber(json.timestamp);
  if (price == null) return fail("pyth", "Bitstamp did not return a last price.", "bitstamp-fallback");
  const timestamp = stamp != null ? Math.round(stamp * 1e3) : deps.now ?? Date.now();
  return ok("pyth", price, timestamp, "bitstamp-fallback", "Bitstamp (Hermes fallback)");
}
async function fetchKraken(token, deps) {
  const pair = token.krakenPair;
  if (!pair) return fail("pyth", "No Kraken pair is configured for this token.", "kraken-fallback");
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(pair)}`;
  const { status, json } = await getJson(fetchFn, url, timeoutMs);
  if (status < 200 || status >= 300) return fail("pyth", `Kraken returned HTTP ${status}.`, "kraken-fallback");
  const body = json;
  if (Array.isArray(body.error) && body.error.length > 0) {
    return fail("pyth", "Kraken rejected the ticker request.", "kraken-fallback");
  }
  const first = body.result ? Object.values(body.result)[0] : void 0;
  const price = asNumber(first?.c?.[0]);
  if (price == null) return fail("pyth", "Kraken did not return a last price.", "kraken-fallback");
  return ok("pyth", price, deps.now ?? Date.now(), "kraken-fallback", "Kraken (Hermes fallback)");
}
async function fetchPyth(token, deps = {}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `${HERMES_LATEST}?ids[]=${encodeURIComponent(token.pythId)}`;
  const headers = {};
  if (deps.pythApiKey) headers.authorization = `Bearer ${deps.pythApiKey}`;
  try {
    const { status, json } = await getJson(fetchFn, url, timeoutMs, { headers });
    if (status === 401 || status === 403) {
      try {
        const bitstamp = await fetchBitstamp(token, deps);
        if (!bitstamp.error) return bitstamp;
      } catch {
      }
      try {
        const kraken = await fetchKraken(token, deps);
        if (!kraken.error) return kraken;
      } catch {
      }
      return fail(
        "pyth",
        "Pyth Hermes now requires an API key, and the public fallback tickers also failed.",
        "hermes"
      );
    }
    if (status < 200 || status >= 300) return fail("pyth", `Pyth Hermes returned HTTP ${status}.`, "hermes");
    const parsed = parseHermes(json, token);
    if ("error" in parsed) return fail("pyth", parsed.error, "hermes");
    return ok("pyth", parsed.price, parsed.timestamp, "hermes");
  } catch (error) {
    const message = error instanceof Error && error.name === "AbortError" ? "Pyth Hermes timed out." : "Pyth Hermes could not be reached.";
    try {
      const bitstamp = await fetchBitstamp(token, deps);
      if (!bitstamp.error) return bitstamp;
    } catch {
    }
    return fail("pyth", message, "hermes");
  }
}
async function fetchCoinbaseSpot(token, deps) {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.coinbase.com/v2/prices/${encodeURIComponent(token.coinbaseProduct)}/spot`;
  const { status, json, headers } = await getJson(fetchFn, url, timeoutMs);
  if (status < 200 || status >= 300) return fail("coinbase", `Coinbase returned HTTP ${status}.`);
  const price = asNumber(json.data?.amount);
  if (price == null) return fail("coinbase", "Coinbase did not return a spot price.");
  return ok("coinbase", price, headerTime(headers, deps.now ?? Date.now()), "spot");
}
async function fetchCoinbase(token, deps = {}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(token.coinbaseProduct)}/ticker`;
  try {
    const { status, json } = await getJson(fetchFn, url, timeoutMs);
    if (status >= 200 && status < 300) {
      const price = asNumber(json.price);
      const timeRaw = json.time;
      const timestamp = typeof timeRaw === "string" ? Date.parse(timeRaw) : NaN;
      if (price != null) {
        return ok("coinbase", price, Number.isFinite(timestamp) ? timestamp : deps.now ?? Date.now(), "exchange");
      }
    }
    return await fetchCoinbaseSpot(token, deps);
  } catch (error) {
    try {
      return await fetchCoinbaseSpot(token, deps);
    } catch {
      const message = error instanceof Error && error.name === "AbortError" ? "Coinbase timed out." : "Coinbase could not be reached.";
      return fail("coinbase", message);
    }
  }
}
async function fetchAllSources(token, deps = {}) {
  const [coingecko, pyth, coinbase] = await Promise.all([
    fetchCoinGecko(token, deps),
    fetchPyth(token, deps),
    fetchCoinbase(token, deps)
  ]);
  return [coingecko, pyth, coinbase];
}

// src/lib/api.ts
var CHECK_LIMIT = 10;
var CHECK_WINDOW_MS = 6e4;
function resolveMode(requested, hasKey) {
  if (requested === "demo") {
    return { mode: "demo", useMock: true, notice: "Demo mode used a local comment, not the live model." };
  }
  if (requested === "live" || requested == null || requested === "") {
    if (!hasKey) {
      return {
        mode: "demo",
        useMock: true,
        notice: "No API key is configured, so this comment used the built-in wording."
      };
    }
    return { mode: "live", useMock: false };
  }
  return { mode: "demo", useMock: true, notice: "Unknown mode; falling back to the built-in wording." };
}
function extractJson(text) {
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
async function completeRecommendation(client, evaluation, token, thresholdPct) {
  const user = buildUserPrompt(evaluation, token, thresholdPct);
  const first = await client.complete({ system: RECOMMEND_SYSTEM, user });
  const parsed = parseRecommendation(extractJson(first));
  if (parsed.ok) return parsed.value;
  const retry = await client.complete({ system: RETRY_SYSTEM, user });
  const second = parseRecommendation(extractJson(retry));
  if (second.ok) return second.value;
  throw new Error("The model response did not match the expected shape.");
}
function buildResult(token, evaluation, thresholdPct, staleMs, now, recommendation) {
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
    recommendation
  };
}
async function executeCheck(input, deps = {}) {
  const parsed = parseCheckInput(input);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  const token = getToken(parsed.value.tokenId);
  if (!token) return { ok: false, status: 400, error: "Unknown token." };
  const now = deps.now ?? Date.now();
  const env = deps.env ?? process.env;
  const apiKey = getGeminiApiKey(env);
  const resolved = resolveMode(parsed.value.mode, Boolean(apiKey));
  const thresholdPct = parsed.value.thresholdPct ?? 0.5;
  const staleMs = parsed.value.staleMs ?? 18e4;
  const raw = deps.quotes ?? await fetchAllSources(token, { fetchFn: deps.fetchFn, now, pythApiKey: getPythApiKey(env) });
  const evaluation = evaluateQuotes(raw, { thresholdPct, staleMs, now });
  if (!evaluation.agree) {
    const refused = refusedRecommendation(evaluation);
    return {
      ok: true,
      result: buildResult(token, evaluation, thresholdPct, staleMs, now, {
        allowed: false,
        mode: "refused",
        headline: refused.headline,
        detail: refused.detail
      })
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
        notice: resolved.notice
      })
    };
  }
  const client = deps.client ?? createGeminiClient(apiKey, getModelId(env));
  try {
    const model = await completeRecommendation(client, evaluation, token, thresholdPct);
    return {
      ok: true,
      result: buildResult(token, evaluation, thresholdPct, staleMs, now, {
        allowed: true,
        mode: "live",
        headline: model.headline,
        detail: model.detail
      })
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
        notice: "The live model failed, so this comment used the built-in wording instead."
      })
    };
  }
}
async function handleCheckHttp(req, res, deps = {}) {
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

// server/check.ts
var maxDuration = 30;
async function handler(req, res) {
  await handleCheckHttp(req, res);
}
export {
  handler as default,
  maxDuration
};
