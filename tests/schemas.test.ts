import { describe, expect, it } from "vitest";
import {
  DEFAULT_STALE_MS,
  DEFAULT_THRESHOLD_PCT,
  MAX_STALE_MS,
  MAX_THRESHOLD_PCT,
  parseCheckInput,
  parseRecommendation,
} from "../src/lib/schemas.js";

describe("parseCheckInput", () => {
  it("applies defaults and normalizes the token id", () => {
    const parsed = parseCheckInput({ tokenId: "BTC" });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.tokenId).toBe("btc");
      expect(parsed.value.thresholdPct).toBe(DEFAULT_THRESHOLD_PCT);
      expect(parsed.value.staleMs).toBe(DEFAULT_STALE_MS);
    }
  });

  it("rejects an unknown token and out-of-range settings", () => {
    expect(parseCheckInput({ tokenId: "usdt" }).ok).toBe(false);
    expect(parseCheckInput({ tokenId: "btc", thresholdPct: 0 }).ok).toBe(false);
    expect(parseCheckInput({ tokenId: "btc", thresholdPct: MAX_THRESHOLD_PCT + 1 }).ok).toBe(false);
    expect(parseCheckInput({ tokenId: "btc", staleMs: 1 }).ok).toBe(false);
    expect(parseCheckInput({ tokenId: "btc", staleMs: MAX_STALE_MS + 1 }).ok).toBe(false);
    expect(parseCheckInput({})).toMatchObject({ ok: false });
  });

  it("accepts a full valid request", () => {
    const parsed = parseCheckInput({ tokenId: "sol", thresholdPct: 0.25, staleMs: 30_000, mode: "demo" });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value).toMatchObject({ tokenId: "sol", thresholdPct: 0.25, staleMs: 30_000, mode: "demo" });
    }
  });
});

describe("parseRecommendation", () => {
  it("accepts a short headline and detail, and rejects empty fields", () => {
    expect(parseRecommendation({ headline: "Sources agree.", detail: "The spread is tight. This is not trading advice." }).ok).toBe(true);
    expect(parseRecommendation({ headline: "", detail: "ok" }).ok).toBe(false);
    expect(parseRecommendation({ headline: "ok" }).ok).toBe(false);
  });
});
