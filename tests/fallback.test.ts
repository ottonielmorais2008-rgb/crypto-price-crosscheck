import { describe, expect, it } from "vitest";
import { demoRecommendation, refusedRecommendation } from "../src/lib/fallback.js";
import { evaluateQuotes } from "../src/lib/math.js";

describe("local recommendation wording", () => {
  const now = 1_000_000;
  const token = { symbol: "BTC", name: "Bitcoin" };

  it("mentions the median and spread when the sources agree, and is not trading advice", () => {
    const evaluation = evaluateQuotes(
      [
        { id: "coingecko", label: "CoinGecko", price: 100, timestamp: now },
        { id: "pyth", label: "Pyth Hermes", price: 100.2, timestamp: now },
        { id: "coinbase", label: "Coinbase", price: 99.9, timestamp: now },
      ],
      { thresholdPct: 0.5, staleMs: 60_000, now },
    );
    const rec = demoRecommendation(evaluation, token, 0.5);
    expect(rec.headline).toMatch(/BTC/i);
    expect(rec.detail).toMatch(/median/i);
    expect(rec.detail).toMatch(/not trading advice/i);
  });

  it("explains why a comment was refused", () => {
    const evaluation = evaluateQuotes(
      [
        { id: "coingecko", label: "CoinGecko", price: 100, timestamp: now },
        { id: "pyth", label: "Pyth Hermes", error: "unauthorized" },
        { id: "coinbase", label: "Coinbase", price: 100, timestamp: now },
      ],
      { thresholdPct: 0.5, staleMs: 60_000, now },
    );
    const rec = refusedRecommendation(evaluation);
    expect(rec.headline).toMatch(/do not agree/i);
    expect(rec.detail).toMatch(/unauthorized|only asked/i);
  });
});
