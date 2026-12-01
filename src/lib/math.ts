import type { Quote, QuoteStatus } from "./schemas.js";

export interface RawQuote {
  id: Quote["id"];
  label: string;
  price?: number;
  timestamp?: number;
  error?: string;
  via?: string;
}

export interface EvaluationOptions {
  thresholdPct: number;
  staleMs: number;
  now?: number;
}

export interface Evaluation {
  quotes: Quote[];
  medianUsd: number | null;
  spreadPct: number | null;
  freshCount: number;
  agree: boolean;
  reasons: string[];
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const even = sorted.length % 2 === 0;
  if (even) return (sorted[mid - 1]! + sorted[mid]!) / 2;
  return sorted[mid]!;
}

export function deviationPct(price: number, reference: number): number {
  if (reference === 0) return 0;
  return ((price - reference) / reference) * 100;
}

export function spreadPct(prices: number[]): number | null {
  if (prices.length < 2) return null;
  const mid = median(prices);
  if (mid == null || mid === 0) return null;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return ((max - min) / mid) * 100;
}

export function ageMs(timestamp: number, now: number): number {
  return Math.max(0, now - timestamp);
}

function isFinitePositive(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function formatPct(value: number): string {
  return `${value.toFixed(2)}%`;
}

function formatAge(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)}s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

export function evaluateQuotes(raw: RawQuote[], options: EvaluationOptions): Evaluation {
  const now = options.now ?? Date.now();
  const priced = raw.filter((quote) => isFinitePositive(quote.price) && !quote.error);
  const prices = priced.map((quote) => quote.price!);
  const mid = median(prices);
  const spread = spreadPct(prices);

  const quotes: Quote[] = raw.map((quote) => {
    const hasPrice = isFinitePositive(quote.price);
    const timestamp = typeof quote.timestamp === "number" && Number.isFinite(quote.timestamp) ? quote.timestamp : undefined;
    const age = timestamp != null ? ageMs(timestamp, now) : undefined;
    const stale = hasPrice && age != null && age > options.staleMs;
    let status: QuoteStatus = "ok";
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
      price: hasPrice ? quote.price : undefined,
      timestamp,
      ageMs: age,
      deviationPct: hasPrice && mid != null ? deviationPct(quote.price!, mid) : undefined,
      error,
      via: quote.via,
    };
  });

  const freshCount = quotes.filter((quote) => quote.status === "ok").length;
  const reasons: string[] = [];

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
    reasons.push(`The spread is ${formatPct(spread)}, above the ${formatPct(options.thresholdPct)} threshold.`);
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
    reasons,
  };
}
