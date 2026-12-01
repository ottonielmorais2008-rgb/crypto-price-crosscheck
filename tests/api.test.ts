import { beforeEach, describe, expect, it } from "vitest";
import { executeCheck, handleCheckHttp, resolveMode, CHECK_LIMIT } from "../src/lib/api.js";
import { resetRateLimit } from "../src/lib/rate-limit.js";
import { agreedQuotes, FakeResponse, post, queueClient } from "./helpers.js";

beforeEach(() => {
  resetRateLimit();
});

describe("resolveMode", () => {
  it("uses a local comment when demo is requested or when no key is present", () => {
    expect(resolveMode("demo", true)).toMatchObject({ mode: "demo", useMock: true });
    expect(resolveMode("live", false)).toMatchObject({ mode: "demo", useMock: true });
    expect(resolveMode("live", true)).toEqual({ mode: "live", useMock: false });
  });
});

describe("executeCheck", () => {
  const now = 5_000_000;

  it("rejects an unknown token", async () => {
    const result = await executeCheck({ tokenId: "usdt" });
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("refuses a model comment when the sources diverge", async () => {
    const quotes = [
      { id: "coingecko" as const, label: "CoinGecko", price: 100, timestamp: now - 1_000 },
      { id: "pyth" as const, label: "Pyth Hermes", price: 103, timestamp: now - 1_000, via: "hermes" },
      { id: "coinbase" as const, label: "Coinbase", price: 100, timestamp: now - 1_000, via: "exchange" },
    ];
    const result = await executeCheck({ tokenId: "btc" }, { now, quotes, env: { GEMINI_API_KEY: "unused" } });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.agree).toBe(false);
      expect(result.result.recommendation.allowed).toBe(false);
      expect(result.result.recommendation.mode).toBe("refused");
      expect(result.result.recommendation.headline).toMatch(/do not agree/i);
    }
  });

  it("returns a local comment when the sources agree and no key is configured", async () => {
    const result = await executeCheck({ tokenId: "eth" }, { now, quotes: agreedQuotes(now), env: {} });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.agree).toBe(true);
      expect(result.result.recommendation.allowed).toBe(true);
      expect(result.result.recommendation.mode).toBe("demo");
      expect(result.result.recommendation.notice).toMatch(/no api key/i);
      expect(result.result.recommendation.detail).toMatch(/not trading advice/i);
      expect(result.result.token.symbol).toBe("ETH");
    }
  });

  it("calls the live model only when the sources agree", async () => {
    const client = queueClient([JSON.stringify({ headline: "The quotes line up.", detail: "Median is consistent. This is a consistency check, not trading advice." })]);
    const result = await executeCheck(
      { tokenId: "btc", mode: "live" },
      { now, quotes: agreedQuotes(now), env: { GEMINI_API_KEY: "test-key" }, client },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.recommendation.mode).toBe("live");
      expect(result.result.recommendation.headline).toBe("The quotes line up.");
      expect(result.result.recommendation.allowed).toBe(true);
    }
  });

  it("retries once if the first model reply is malformed, then falls back", async () => {
    const retry = queueClient([
      "not json",
      JSON.stringify({ headline: "Recovered after a retry.", detail: "The sources still agree. This is a consistency check, not trading advice." }),
    ]);
    const recovered = await executeCheck(
      { tokenId: "btc", mode: "live" },
      { now, quotes: agreedQuotes(now), env: { GEMINI_API_KEY: "test-key" }, client: retry },
    );
    expect(recovered.ok).toBe(true);
    if (recovered.ok) expect(recovered.result.recommendation.headline).toBe("Recovered after a retry.");

    const failing = queueClient(["nope", "still nope"]);
    const fallback = await executeCheck(
      { tokenId: "btc", mode: "live" },
      { now, quotes: agreedQuotes(now), env: { GEMINI_API_KEY: "test-key" }, client: failing },
    );
    expect(fallback.ok).toBe(true);
    if (fallback.ok) {
      expect(fallback.result.recommendation.mode).toBe("demo");
      expect(fallback.result.recommendation.notice).toMatch(/live model failed/i);
    }
  });
});

describe("handleCheckHttp", () => {
  const now = 5_000_000;

  it("handles CORS preflight, rejects GET, and validates JSON", async () => {
    const options = new FakeResponse();
    await handleCheckHttp({ method: "OPTIONS" }, options);
    expect(options.statusCode).toBe(204);

    const get = new FakeResponse();
    await handleCheckHttp({ method: "GET" }, get);
    expect(get.statusCode).toBe(405);

    const bad = new FakeResponse();
    await handleCheckHttp({ method: "POST", body: "{", headers: { "content-type": "application/json" } }, bad);
    expect(bad.statusCode).toBe(400);
  });

  it("rate-limits repeated checks from the same IP", async () => {
    const deps = { now, quotes: agreedQuotes(now), env: {} };
    for (let i = 0; i < CHECK_LIMIT; i += 1) {
      const res = new FakeResponse();
      await handleCheckHttp(post({ tokenId: "btc" }), res, deps);
      expect(res.statusCode).toBe(200);
    }
    const blocked = new FakeResponse();
    await handleCheckHttp(post({ tokenId: "btc" }), blocked, deps);
    expect(blocked.statusCode).toBe(429);
  });
});
