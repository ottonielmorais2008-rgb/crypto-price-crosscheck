import { SOURCE_LABELS, type SourceId } from "./schemas.js";
import type { Token } from "./tokens.js";
import type { RawQuote } from "./math.js";

export const SOURCE_TIMEOUT_MS = 8_000;
export const USER_AGENT = "CryptoPriceCrosscheck/1.0 (https://github.com/ottonielmorais2008-rgb/crypto-price-crosscheck)";

export type FetchFn = typeof fetch;

export interface SourceDeps {
  fetchFn?: FetchFn;
  now?: number;
  pythApiKey?: string;
  timeoutMs?: number;
}

const HERMES_LATEST = "https://hermes.pyth.network/v2/updates/price/latest";

function abortable(timeoutMs: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}

async function getJson(
  fetchFn: FetchFn,
  url: string,
  timeoutMs: number,
  init: RequestInit = {},
): Promise<{ status: number; json: unknown; headers: Headers }> {
  const { signal, cancel } = abortable(timeoutMs);
  try {
    const response = await fetchFn(url, {
      ...init,
      signal,
      headers: {
        accept: "application/json",
        "user-agent": USER_AGENT,
        ...(init.headers ?? {}),
      },
    });
    const text = await response.text();
    let json: unknown = text;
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

function fail(id: SourceId, error: string, via?: string): RawQuote {
  return { id, label: SOURCE_LABELS[id], error, via };
}

function ok(id: SourceId, price: number, timestamp: number, via?: string, label = SOURCE_LABELS[id]): RawQuote {
  return { id, label, price, timestamp, via };
}

function headerTime(headers: Headers, fallback: number): number {
  const raw = headers.get("date") ?? headers.get("Date");
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

export async function fetchCoinGecko(token: Token, deps: SourceDeps = {}): Promise<RawQuote> {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(token.coingeckoId)}&vs_currencies=usd&include_last_updated_at=true`;
  try {
    const { status, json } = await getJson(fetchFn, url, timeoutMs);
    if (status === 429) return fail("coingecko", "CoinGecko rate-limited the request.");
    if (status < 200 || status >= 300) return fail("coingecko", `CoinGecko returned HTTP ${status}.`);
    const row = (json as Record<string, { usd?: unknown; last_updated_at?: unknown }>)[token.coingeckoId];
    const price = asNumber(row?.usd);
    if (price == null) return fail("coingecko", "CoinGecko did not return a USD price.");
    const updated = asNumber(row?.last_updated_at);
    const timestamp = updated != null ? Math.round(updated * 1000) : (deps.now ?? Date.now());
    return ok("coingecko", price, timestamp);
  } catch (error) {
    const message = error instanceof Error && error.name === "AbortError" ? "CoinGecko timed out." : "CoinGecko could not be reached.";
    return fail("coingecko", message);
  }
}

function parseHermes(json: unknown, token: Token): { price: number; timestamp: number } | { error: string } {
  const parsed = (json as { parsed?: { id?: string; price?: { price?: unknown; expo?: unknown; publish_time?: unknown } }[] })?.parsed;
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
  return { price, timestamp: Math.round(published * 1000) };
}

async function fetchBitstamp(token: Token, deps: SourceDeps): Promise<RawQuote> {
  const pair = token.bitstampPair;
  if (!pair) return fail("pyth", "No Bitstamp pair is configured for this token.", "bitstamp-fallback");
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://www.bitstamp.net/api/v2/ticker/${encodeURIComponent(pair)}/`;
  const { status, json } = await getJson(fetchFn, url, timeoutMs);
  if (status < 200 || status >= 300) return fail("pyth", `Bitstamp returned HTTP ${status}.`, "bitstamp-fallback");
  const price = asNumber((json as { last?: unknown }).last);
  const stamp = asNumber((json as { timestamp?: unknown }).timestamp);
  if (price == null) return fail("pyth", "Bitstamp did not return a last price.", "bitstamp-fallback");
  const timestamp = stamp != null ? Math.round(stamp * 1000) : (deps.now ?? Date.now());
  return ok("pyth", price, timestamp, "bitstamp-fallback", "Bitstamp (Hermes fallback)");
}

async function fetchKraken(token: Token, deps: SourceDeps): Promise<RawQuote> {
  const pair = token.krakenPair;
  if (!pair) return fail("pyth", "No Kraken pair is configured for this token.", "kraken-fallback");
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(pair)}`;
  const { status, json } = await getJson(fetchFn, url, timeoutMs);
  if (status < 200 || status >= 300) return fail("pyth", `Kraken returned HTTP ${status}.`, "kraken-fallback");
  const body = json as { error?: unknown; result?: Record<string, { c?: unknown[] }> };
  if (Array.isArray(body.error) && body.error.length > 0) {
    return fail("pyth", "Kraken rejected the ticker request.", "kraken-fallback");
  }
  const first = body.result ? Object.values(body.result)[0] : undefined;
  const price = asNumber(first?.c?.[0]);
  if (price == null) return fail("pyth", "Kraken did not return a last price.", "kraken-fallback");
  return ok("pyth", price, deps.now ?? Date.now(), "kraken-fallback", "Kraken (Hermes fallback)");
}

export async function fetchPyth(token: Token, deps: SourceDeps = {}): Promise<RawQuote> {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `${HERMES_LATEST}?ids[]=${encodeURIComponent(token.pythId)}`;
  const headers: Record<string, string> = {};
  if (deps.pythApiKey) headers.authorization = `Bearer ${deps.pythApiKey}`;
  try {
    const { status, json } = await getJson(fetchFn, url, timeoutMs, { headers });
    if (status === 401 || status === 403) {
      try {
        const bitstamp = await fetchBitstamp(token, deps);
        if (!bitstamp.error) return bitstamp;
      } catch {
        // Fall through to Kraken.
      }
      try {
        const kraken = await fetchKraken(token, deps);
        if (!kraken.error) return kraken;
      } catch {
        // Fall through to the auth error.
      }
      return fail(
        "pyth",
        "Pyth Hermes now requires an API key, and the public fallback tickers also failed.",
        "hermes",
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
      // Ignore and return the Hermes error.
    }
    return fail("pyth", message, "hermes");
  }
}

async function fetchCoinbaseSpot(token: Token, deps: SourceDeps): Promise<RawQuote> {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.coinbase.com/v2/prices/${encodeURIComponent(token.coinbaseProduct)}/spot`;
  const { status, json, headers } = await getJson(fetchFn, url, timeoutMs);
  if (status < 200 || status >= 300) return fail("coinbase", `Coinbase returned HTTP ${status}.`);
  const price = asNumber((json as { data?: { amount?: unknown } }).data?.amount);
  if (price == null) return fail("coinbase", "Coinbase did not return a spot price.");
  return ok("coinbase", price, headerTime(headers, deps.now ?? Date.now()), "spot");
}

export async function fetchCoinbase(token: Token, deps: SourceDeps = {}): Promise<RawQuote> {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(token.coinbaseProduct)}/ticker`;
  try {
    const { status, json } = await getJson(fetchFn, url, timeoutMs);
    if (status >= 200 && status < 300) {
      const price = asNumber((json as { price?: unknown }).price);
      const timeRaw = (json as { time?: unknown }).time;
      const timestamp = typeof timeRaw === "string" ? Date.parse(timeRaw) : NaN;
      if (price != null) {
        return ok("coinbase", price, Number.isFinite(timestamp) ? timestamp : (deps.now ?? Date.now()), "exchange");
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

export async function fetchAllSources(token: Token, deps: SourceDeps = {}): Promise<RawQuote[]> {
  const [coingecko, pyth, coinbase] = await Promise.all([
    fetchCoinGecko(token, deps),
    fetchPyth(token, deps),
    fetchCoinbase(token, deps),
  ]);
  return [coingecko, pyth, coinbase];
}
