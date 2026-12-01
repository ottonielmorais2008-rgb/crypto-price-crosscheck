import { useMemo, useState } from "react";
import {
  DEFAULT_STALE_MS,
  DEFAULT_THRESHOLD_PCT,
  MAX_STALE_MS,
  MAX_THRESHOLD_PCT,
  MIN_STALE_MS,
  MIN_THRESHOLD_PCT,
  type CheckResult,
} from "./lib/schemas";
import { DEFAULT_TOKEN_ID, TOKENS } from "./lib/tokens";

const SOURCE_URL = "https://github.com/ottonielmorais2008-rgb/crypto-price-crosscheck";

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

function formatPct(value: number, digits = 2): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

function formatAge(ms: number | undefined): string {
  if (ms == null) return "—";
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)} s`;
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}

function formatClock(timestamp: number | undefined): string {
  if (timestamp == null) return "—";
  return new Date(timestamp).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function statusLabel(result: CheckResult | null): { tone: "agree" | "diverge" | "wait"; text: string } {
  if (!result) return { tone: "wait", text: "Awaiting check" };
  if (result.agree) return { tone: "agree", text: "Sources agree" };
  return { tone: "diverge", text: "Sources do not agree" };
}

export function App() {
  const [tokenId, setTokenId] = useState(DEFAULT_TOKEN_ID);
  const [thresholdPct, setThresholdPct] = useState(DEFAULT_THRESHOLD_PCT);
  const [staleMs, setStaleMs] = useState(DEFAULT_STALE_MS);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const token = TOKENS.find((item) => item.id === tokenId) ?? TOKENS[0]!;
  const badge = statusLabel(result);
  const staleMinutes = staleMs / 60_000;

  const rows = useMemo(() => result?.quotes ?? [], [result]);

  async function run(mode: "live" | "demo") {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tokenId, thresholdPct, staleMs, mode }),
      });
      const body = (await response.json()) as CheckResult & { error?: string };
      if (!response.ok) {
        setError(body.error ?? "The check failed.");
        return;
      }
      setResult(body);
    } catch {
      setError("The check could not be completed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <p className="disclaimer">
        Read-only educational demo. This is not trading advice, not a price you should trade on, and it never
        connects a wallet or moves funds.
      </p>

      <header className="hero">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div>
            <p className="eyebrow">Price integrity desk</p>
            <h1>Crypto Price Cross-Checker</h1>
            <p className="tagline">
              Compare a token&apos;s USD price across CoinGecko, Pyth Hermes and Coinbase. The model only comments
              when every source is fresh and the spread stays inside the threshold.
            </p>
          </div>
        </div>
        <div className="badges">
          <span className="badge">Read-only</span>
          <span className="badge">No wallet</span>
          <a className="badge link" href={SOURCE_URL} target="_blank" rel="noreferrer">
            Source
          </a>
        </div>
      </header>

      <section className="layout">
        <aside className="panel form">
          <div className="panel-head">
            <h2>Check a token</h2>
          </div>
          <div className="token-grid" role="listbox" aria-label="Token">
            {TOKENS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={item.id === tokenId}
                className={item.id === tokenId ? "token on" : "token"}
                onClick={() => setTokenId(item.id)}
              >
                <strong>{item.symbol}</strong>
                <span>{item.name}</span>
              </button>
            ))}
          </div>

          <label className="slider">
            <span>
              Divergence threshold <strong>{thresholdPct.toFixed(2)}%</strong>
            </span>
            <input
              type="range"
              min={MIN_THRESHOLD_PCT}
              max={MAX_THRESHOLD_PCT}
              step={0.05}
              value={thresholdPct}
              onChange={(event) => setThresholdPct(Number(event.target.value))}
            />
          </label>

          <label className="slider">
            <span>
              Stale after <strong>{staleMinutes.toFixed(1)} min</strong>
            </span>
            <input
              type="range"
              min={MIN_STALE_MS}
              max={MAX_STALE_MS}
              step={15_000}
              value={staleMs}
              onChange={(event) => setStaleMs(Number(event.target.value))}
            />
          </label>

          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void run("live")}>
              {busy ? "Checking…" : `Cross-check ${token.symbol}`}
            </button>
            <button type="button" className="ghost" disabled={busy} onClick={() => void run("demo")}>
              Demo comment
            </button>
          </div>
          {error ? <p className="error">{error}</p> : null}
          <p className="fineprint muted small">
            Live comments come from Gemini on the server, only after the sources agree. If the key is missing, a
            local comment is used instead. Since August 2026 Hermes may require a key; when it does, this check
            falls back to Bitstamp or Kraken and labels that row clearly.
          </p>
        </aside>

        <div className="stack">
          <section className="panel readout">
            <div className="panel-head">
              <h2>
                {token.name} <span className="muted">{token.symbol}/USD</span>
              </h2>
              <span className={`pill ${badge.tone}`}>{badge.text}</span>
            </div>
            <div className="metrics">
              <div>
                <p className="metric-label">Median</p>
                <p className="metric-value">{result?.medianUsd != null ? formatUsd(result.medianUsd) : "—"}</p>
              </div>
              <div>
                <p className="metric-label">Spread</p>
                <p className="metric-value">
                  {result?.spreadPct != null ? formatPct(result.spreadPct).replace(/^\+/, "") : "—"}
                </p>
              </div>
              <div>
                <p className="metric-label">Fresh sources</p>
                <p className="metric-value">{result ? `${result.freshCount}/3` : "—"}</p>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Evidence table</h2>
              {result ? <span className="muted small">{new Date(result.checkedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC</span> : null}
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Price</th>
                    <th>Timestamp</th>
                    <th>Age</th>
                    <th>Deviation</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="muted">
                        Run a cross-check to fill the table.
                      </td>
                    </tr>
                  ) : (
                    rows.map((quote) => (
                      <tr key={quote.id} className={quote.status}>
                        <td>
                          <strong>{quote.label}</strong>
                          {quote.via && quote.via !== "hermes" && quote.via !== "exchange" && quote.via !== "spot" ? (
                            <div className="muted small">{quote.via}</div>
                          ) : null}
                        </td>
                        <td className="num">{quote.price != null ? formatUsd(quote.price) : "—"}</td>
                        <td className="num small">{formatClock(quote.timestamp)}</td>
                        <td className="num">{formatAge(quote.ageMs)}</td>
                        <td className="num">{quote.deviationPct != null ? formatPct(quote.deviationPct, 3) : "—"}</td>
                        <td>
                          <span className={`pill ${quote.status}`}>
                            {quote.status === "ok" ? "Fresh" : quote.status === "stale" ? "Stale" : "Failed"}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className={`panel rec ${result?.recommendation.mode ?? "empty"}`}>
            <div className="panel-head">
              <h2>Model comment</h2>
              {result?.recommendation.mode ? <span className="badge">{result.recommendation.mode}</span> : null}
            </div>
            {result ? (
              <>
                <p className="headline">{result.recommendation.headline}</p>
                <p>{result.recommendation.detail}</p>
                {result.reasons.length > 0 ? (
                  <ul className="reasons">
                    {result.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : null}
                {result.recommendation.notice ? <p className="notice">{result.recommendation.notice}</p> : null}
              </>
            ) : (
              <p className="muted">The model is asked for a short comment only after the three sources agree.</p>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}
