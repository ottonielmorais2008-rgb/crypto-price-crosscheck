import type { HttpRequest, HttpResponse } from "../src/lib/http.js";
import type { LlmClient } from "../src/lib/gemini.js";
import type { RawQuote } from "../src/lib/math.js";

export class FakeResponse implements HttpResponse {
  statusCode = 200;
  body: unknown;
  headers: Record<string, string> = {};

  status(code: number): HttpResponse {
    this.statusCode = code;
    return this;
  }

  json(body: unknown): void {
    this.body = body;
  }

  setHeader(name: string, value: string): void {
    this.headers[name] = value;
  }
}

export function post(body: unknown, headers: Record<string, string | string[] | undefined> = {}, ip = "127.0.0.1"): HttpRequest {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    socket: { remoteAddress: ip },
  };
}

export function queueClient(replies: string[]): LlmClient {
  const queue = [...replies];
  return {
    async complete() {
      const next = queue.shift();
      if (next == null) throw new Error("No queued model reply.");
      return next;
    },
  };
}

export function agreedQuotes(now = 1_000_000): RawQuote[] {
  return [
    { id: "coingecko", label: "CoinGecko", price: 100, timestamp: now - 5_000 },
    { id: "pyth", label: "Pyth Hermes", price: 100.2, timestamp: now - 1_000, via: "hermes" },
    { id: "coinbase", label: "Coinbase", price: 99.9, timestamp: now - 2_000, via: "exchange" },
  ];
}
