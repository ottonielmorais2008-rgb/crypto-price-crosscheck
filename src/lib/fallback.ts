import type { Evaluation } from "./math.js";
import type { ModelRecommendation } from "./schemas.js";

function formatUsd(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatPct(value: number): string {
  return `${value.toFixed(2)}%`;
}

export function demoRecommendation(evaluation: Evaluation, token: { symbol: string; name: string }, thresholdPct: number): ModelRecommendation {
  const mid = evaluation.medianUsd != null ? formatUsd(evaluation.medianUsd) : "unavailable";
  const spread = evaluation.spreadPct != null ? formatPct(evaluation.spreadPct) : "n/a";
  return {
    headline: `${token.symbol} quotes agree within ${spread}.`,
    detail: `The ${evaluation.freshCount} fresh sources sit within ${formatPct(thresholdPct)} of each other. The median USD price is ${mid}, and the spread is ${spread}. This is a consistency check, not trading advice.`,
  };
}

export function refusedRecommendation(evaluation: Evaluation): ModelRecommendation {
  const why = evaluation.reasons.length > 0 ? evaluation.reasons.join(" ") : "The sources did not fully agree.";
  return {
    headline: "No recommendation: the sources do not agree.",
    detail: `${why} The model is only asked for a comment when every source is fresh and the spread is within the threshold. This is a consistency check, not trading advice.`,
  };
}
