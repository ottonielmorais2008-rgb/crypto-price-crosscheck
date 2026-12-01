# Crypto Price Cross-Checker

**Live demo:** https://crypto-price-crosscheck.vercel.app

A read-only desk that fetches a token's USD price from three public sources — CoinGecko, Pyth Hermes and Coinbase — and shows whether they agree. Each quote is listed with its price, timestamp and deviation from the median. The app flags a wide spread, a stale quote, or a source that failed. Gemini (`gemini-3.5-flash-lite`) is asked for a short comment only when every source is fresh and the spread is inside a configurable threshold. Otherwise the comment is refused and the reasons stay on screen.

This is an educational demo, not trading advice. It never connects a wallet and never moves funds.

The idea comes from the observation that an agent that trusts a single unverified price can make a bad decision. See [the original post](https://x.com/GISTEROTF/status/2127066951314768266).

## How it works

1. **Pick a token** — Bitcoin, Ether, Solana and a short list of other liquid USD pairs are built in.
2. **Set the limits** — the default spread threshold is 0.5%. A quote older than three minutes is stale. Both values can be changed.
3. **Cross-check** — `POST /api/check` fetches the three sources on the server, computes the median, the spread and per-source deviation, and returns an evidence table.
4. **Comment** — if, and only if, the sources agree, the serverless function asks Gemini for a short consistency comment, validated with Zod and retried once if the shape is wrong.
5. **Fallback** — if the API key is missing or the model fails, a local comment is used instead, still only when the sources agree. Requests are rate-limited.

The Gemini API key lives only in a Vercel environment variable and is never sent to the browser.

### Sources

| Source | Endpoint | Notes |
| --- | --- | --- |
| CoinGecko | `GET /api/v3/simple/price` | Public, no key. Uses `last_updated_at`. |
| Pyth Hermes | `GET https://hermes.pyth.network/v2/updates/price/latest` | Used when it accepts an unauthenticated request, or when `PYTH_API_KEY` is set. |
| Coinbase | Exchange ticker, with the public spot API as a backup | Public, no key. The ticker includes a timestamp. |

Since 26 August 2026, Hermes has required an API key. This demo stays no-key: if Hermes returns 401 or 403, the Pyth row falls back to Bitstamp's public ticker, or Kraken if that pair is missing, and the row is labelled as a fallback. The on-chain Pyth contract is not used here, because it is a pull oracle and can lag by a long time unless someone pays to update it.

## Tech

- React 19, TypeScript, Vite
- Zod schemas for the check request and the model output
- Vercel serverless function for fetching prices and calling Gemini
- Vitest unit tests for divergence math, staleness, Zod validation, the source parsers (including the Hermes fallback) and the API handler with a mocked model
- GitHub Actions: lint, typecheck, test and build on every push and pull request

```
src/lib/tokens.ts     Token list and public source identifiers
src/lib/math.ts       Median, deviation, spread, agree / stale / fail rules
src/lib/sources.ts    CoinGecko, Hermes, Coinbase, and public fallbacks
src/lib/schemas.ts    Zod contracts for requests, quotes and comments
src/lib/api.ts        /api/check handler, rate limit and model gate
```

## Limits

- This is a consistency check, not a trading signal, a valuation, or financial advice.
- Public APIs can be delayed, rate-limited or briefly wrong. A tight spread is not a guarantee that the price is "correct".
- When Hermes requires a key and no `PYTH_API_KEY` is set, one of the three rows is a public venue fallback, not a Pyth quote.
- There is a simple per-IP rate limit on the API.

## Running it yourself

Requires Node.js 20.9+.

```bash
npm install
npm test
npm run dev
```

The Vite dev server also serves `/api/check`. To try the live model locally, copy `.env.example` to `.env` and set `GEMINI_API_KEY`. The demo path works without it. `PYTH_API_KEY` is optional.

## License

[MIT](LICENSE)
