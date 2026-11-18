import { challengeVendor, classifyResponse } from "../diagnose";
import type { Fetcher, FetchRequest, FetchResult } from "../types";

export const USER_AGENT = "Mozilla/5.0 (compatible; HomeFinder/0.2; personal rental search)";

/** Requisição HTTP direta. Gratuita e rápida; funciona em sites com HTML renderizado no servidor. */
export class HttpFetcher implements Fetcher {
  readonly method = "http" as const;
  constructor(private fetchImpl: typeof fetch = fetch, private timeoutMs = 20_000) {}
  available() { return { ok: true as const }; }

  async fetch(req: FetchRequest): Promise<FetchResult> {
    try {
      const res = await this.fetchImpl(req.url, {
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-IE,en;q=0.9",
        },
      });
      const html = await res.text();
      const finalUrl = res.url || req.url;
      const kind = classifyResponse(res.status, html, finalUrl);
      if (kind) return { ok: false, method: this.method, url: req.url, kind, status: res.status, message: `HTTP ${res.status}${kind === "antibot_challenge" && challengeVendor(html) ? ` — desafio ${challengeVendor(html)}` : ""}`, body: html.slice(0, 500_000) };
      return { ok: true, method: this.method, url: req.url, finalUrl, status: res.status, html, creditsUsed: 0 };
    } catch (e) {
      const timeout = e instanceof Error && e.name === "TimeoutError";
      return { ok: false, method: this.method, url: req.url, kind: timeout ? "timeout" : "network", message: String(e instanceof Error ? e.message : e) };
    }
  }
}
