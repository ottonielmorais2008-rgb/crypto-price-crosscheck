import { describe, expect, it } from "vitest";
import { fetchAllSources, fetchCoinGecko, fetchCoinbase, fetchPyth, type FetchFn } from "../src/lib/sources.js";
import { getToken } from "../src/lib/tokens.js";

const btc = getToken("btc")!;

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function router(table: Record<string, Response | (() => Response)>): FetchFn {
  return async (input) => {
    const url = String(input);
    const match = Object.entries(table).find(([key]) => url.includes(key));
    if (!match) throw new Error(`Unexpected fetch: ${url}`);
    const value = match[1];
    return typeof value === "function" ? value() : value.clone();
  };
}

describe("source fetchers", () => {
  it("parses a CoinGecko USD price and last_updated_at", async () => {
    const fetchFn = router({
      "api.coingecko.com": jsonResponse({ bitcoin: { usd: 60890.12, last_updated_at: 1_700_000_000 } }),
    });
    const quote = await fetchCoinGecko(btc, { fetchFn });
    expect(quote).toMatchObject({ id: "coingecko", price: 60890.12, timestamp: 1_700_000_000_000 });
    expect(quote.error).toBeUndefined();
  });

  it("parses a Coinbase exchange ticker and falls back to the spot API", async () => {
    const fetchFn = router({
      "api.exchange.coinbase.com": jsonResponse({ price: "60883.58", time: "2026-12-01T16:00:00.000Z" }),
    });
    const quote = await fetchCoinbase(btc, { fetchFn });
    expect(quote.price).toBeCloseTo(60883.58);
    expect(quote.timestamp).toBe(Date.parse("2026-12-01T16:00:00.000Z"));
    expect(quote.via).toBe("exchange");

    const fallback = router({
      "api.exchange.coinbase.com": jsonResponse({ message: "not found" }, 404),
      "api.coinbase.com/v2/prices": jsonResponse({ data: { amount: "60810.00", base: "BTC", currency: "USD" } }, 200, {
        date: "Tue, 01 Dec 2026 16:00:00 GMT",
      }),
    });
    const spot = await fetchCoinbase(btc, { fetchFn: fallback });
    expect(spot.price).toBeCloseTo(60810);
    expect(spot.via).toBe("spot");
  });

  it("parses a Hermes price using expo and publish_time", async () => {
    const fetchFn = router({
      "hermes.pyth.network": jsonResponse({
        parsed: [
          {
            id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
            price: { price: "60890120000", expo: -6, publish_time: 1_700_000_010 },
          },
        ],
      }),
    });
    const quote = await fetchPyth(btc, { fetchFn });
    expect(quote.price).toBeCloseTo(60890.12);
    expect(quote.timestamp).toBe(1_700_000_010_000);
    expect(quote.via).toBe("hermes");
    expect(quote.label).toBe("Pyth Hermes");
  });

  it("falls back to Bitstamp when Hermes returns 401", async () => {
    const fetchFn = router({
      "hermes.pyth.network": jsonResponse("unauthorized", 401),
      "bitstamp.net": jsonResponse({ last: "60871.24", timestamp: "1700000020" }),
    });
    const quote = await fetchPyth(btc, { fetchFn });
    expect(quote.price).toBeCloseTo(60871.24);
    expect(quote.timestamp).toBe(1_700_000_020_000);
    expect(quote.via).toBe("bitstamp-fallback");
    expect(quote.label).toMatch(/Bitstamp/i);
  });

  it("falls back to Kraken when Hermes is unauthorized and Bitstamp is missing", async () => {
    const sui = getToken("sui")!;
    const fetchFn = router({
      "hermes.pyth.network": jsonResponse("unauthorized", 401),
      "api.kraken.com": jsonResponse({ error: [], result: { SUIUSD: { c: ["1.2345", "10"] } } }),
    });
    const quote = await fetchPyth(sui, { fetchFn });
    expect(quote.price).toBeCloseTo(1.2345);
    expect(quote.via).toBe("kraken-fallback");
    expect(quote.label).toMatch(/Kraken/i);
  });

  it("reports a clear error when Hermes is unauthorized and every fallback fails", async () => {
    const fetchFn = router({
      "hermes.pyth.network": jsonResponse("unauthorized", 401),
      "bitstamp.net": jsonResponse({ error: "down" }, 500),
      "api.kraken.com": jsonResponse({ error: ["EService:Unavailable"], result: {} }),
    });
    const quote = await fetchPyth(btc, { fetchFn });
    expect(quote.error).toMatch(/requires an API key/i);
  });

  it("fetches all three sources in parallel", async () => {
    const fetchFn = router({
      "api.coingecko.com": jsonResponse({ bitcoin: { usd: 100, last_updated_at: 1_700 } }),
      "hermes.pyth.network": jsonResponse({
        parsed: [{ id: btc.pythId.slice(2), price: { price: "10020", expo: -2, publish_time: 1_701 } }],
      }),
      "api.exchange.coinbase.com": jsonResponse({ price: "99.90", time: "2026-12-01T16:00:00.000Z" }),
    });
    const quotes = await fetchAllSources(btc, { fetchFn });
    expect(quotes.map((quote) => quote.id)).toEqual(["coingecko", "pyth", "coinbase"]);
    expect(quotes.every((quote) => quote.price != null && !quote.error)).toBe(true);
  });
});
