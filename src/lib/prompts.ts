import type { Evaluation } from "./math.js";

export const RECOMMEND_SYSTEM = `You comment on whether public USD price sources agree with each other.
You are not a financial adviser. Never tell the user to buy, sell, hold, enter, exit or size a trade.
Do not predict future prices. Do not mention wallets, exchanges as places to trade, or investment strategy.
Return JSON only, with two fields:
- headline: a short sentence, at most 80 characters, about consistency of the quotes
- detail: two or three short sentences that refer to the median price, the spread and the evidence table. Repeat that this is a consistency check, not trading advice.
Only write a recommendation when the sources agree, which they will in the prompt you receive.`;

export const RETRY_SYSTEM = `${RECOMMEND_SYSTEM}
Your previous reply was not valid JSON in the required shape. Reply again with only {"headline":"...","detail":"..."}.`;

export function buildUserPrompt(evaluation: Evaluation, token: { symbol: string; name: string }, thresholdPct: number): string {
  const rows = evaluation.quotes
    .map((quote) => {
      const price = quote.price != null ? quote.price.toFixed(6) : "n/a";
      const dev = quote.deviationPct != null ? `${quote.deviationPct.toFixed(3)}%` : "n/a";
      const via = quote.via ? ` via ${quote.via}` : "";
      return `- ${quote.label}${via}: status=${quote.status}, price=${price}, deviation=${dev}`;
    })
    .join("\n");
  return [
    `Token: ${token.name} (${token.symbol}) priced in USD.`,
    `The three sources agree.`,
    `Median USD price: ${evaluation.medianUsd?.toFixed(6) ?? "n/a"}.`,
    `Spread: ${evaluation.spreadPct?.toFixed(3) ?? "n/a"}%. Threshold: ${thresholdPct.toFixed(3)}%.`,
    "Evidence:",
    rows,
  ].join("\n");
}
