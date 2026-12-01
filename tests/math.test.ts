import { describe, expect, it } from "vitest";
import { deviationPct, evaluateQuotes, median, spreadPct } from "../src/lib/math.js";

describe("median and spread", () => {
  it("returns null for an empty list and the mid value for odd and even lists", () => {
    expect(median([])).toBeNull();
    expect(median([3])).toBe(3);
    expect(median([1, 3, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it("computes deviation and spread against the median", () => {
    expect(deviationPct(103, 100)).toBeCloseTo(3);
    expect(deviationPct(97, 100)).toBeCloseTo(-3);
    expect(spreadPct([100])).toBeNull();
    expect(spreadPct([99, 100, 101])).toBeCloseTo(2);
  });
});

describe("evaluateQuotes", () => {
  const now = 1_000_000;
  const base = { thresholdPct: 0.5, staleMs: 60_000, now };

  it("marks the sources as agreed when all three are fresh and tight", () => {
    const result = evaluateQuotes(
      [
        { id: "coingecko", label: "CoinGecko", price: 100, timestamp: now - 1_000 },
        { id: "pyth", label: "Pyth Hermes", price: 100.2, timestamp: now - 2_000 },
        { id: "coinbase", label: "Coinbase", price: 99.9, timestamp: now - 3_000 },
      ],
      base,
    );
    expect(result.agree).toBe(true);
    expect(result.freshCount).toBe(3);
    expect(result.medianUsd).toBeCloseTo(100);
    expect(result.spreadPct).toBeLessThanOrEqual(0.5);
    expect(result.reasons).toEqual([]);
    expect(result.quotes[1]?.deviationPct).toBeCloseTo(0.2);
  });

  it("flags a spread above the configured threshold", () => {
    const result = evaluateQuotes(
      [
        { id: "coingecko", label: "CoinGecko", price: 100, timestamp: now - 1_000 },
        { id: "pyth", label: "Pyth Hermes", price: 102, timestamp: now - 1_000 },
        { id: "coinbase", label: "Coinbase", price: 100, timestamp: now - 1_000 },
      ],
      base,
    );
    expect(result.agree).toBe(false);
    expect(result.spreadPct).toBeCloseTo(2);
    expect(result.reasons.some((reason) => /spread is 2\.00%/.test(reason))).toBe(true);
  });

  it("flags a stale quote even when the prices otherwise agree", () => {
    const result = evaluateQuotes(
      [
        { id: "coingecko", label: "CoinGecko", price: 100, timestamp: now - 1_000 },
        { id: "pyth", label: "Pyth Hermes", price: 100, timestamp: now - 120_000 },
        { id: "coinbase", label: "Coinbase", price: 100, timestamp: now - 1_000 },
      ],
      base,
    );
    expect(result.agree).toBe(false);
    expect(result.quotes[1]?.status).toBe("stale");
    expect(result.freshCount).toBe(2);
    expect(result.reasons[0]).toMatch(/Pyth Hermes is stale/i);
  });

  it("flags a failing source and still reports deviation for the others", () => {
    const result = evaluateQuotes(
      [
        { id: "coingecko", label: "CoinGecko", price: 100, timestamp: now - 1_000 },
        { id: "pyth", label: "Pyth Hermes", error: "unauthorized" },
        { id: "coinbase", label: "Coinbase", price: 100.2, timestamp: now - 1_000 },
      ],
      base,
    );
    expect(result.agree).toBe(false);
    expect(result.quotes[1]?.status).toBe("error");
    expect(result.medianUsd).toBeCloseTo(100.1);
    expect(result.reasons[0]).toMatch(/Pyth Hermes failed: unauthorized/);
  });

  it("treats a missing or non-positive price as a failure", () => {
    const result = evaluateQuotes(
      [
        { id: "coingecko", label: "CoinGecko", price: 0, timestamp: now },
        { id: "pyth", label: "Pyth Hermes", price: 100, timestamp: now },
        { id: "coinbase", label: "Coinbase" },
      ],
      base,
    );
    expect(result.quotes[0]?.status).toBe("error");
    expect(result.quotes[2]?.status).toBe("error");
    expect(result.agree).toBe(false);
  });
});
