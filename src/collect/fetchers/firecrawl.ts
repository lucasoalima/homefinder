import { challengeVendor, classifyResponse } from "../diagnose";
import type { FailureKind, Fetcher, FetchFail, FetchRequest, FetchResult } from "../types";

export type FirecrawlProxy = "basic" | "auto" | "stealth";

export class CreditBudget {
  used = 0;
  constructor(public readonly limit: number) {}
  canSpend(n: number) { return this.used + n <= this.limit; }
  spend(n: number) { this.used += n; }
}

interface FirecrawlResponse {
  success?: boolean;
  error?: string;
  data?: { rawHtml?: string; html?: string; json?: unknown; metadata?: { statusCode?: number; url?: string; sourceURL?: string; creditsUsed?: number } };
}

/**
 * Firecrawl v2 /scrape. Proxy configurado por fonte: "basic" é o padrão; "auto" deixa o Firecrawl
 * repetir com proxies stealth quando o básico falha (até 5 créditos/página).
 */
export class FirecrawlFetcher implements Fetcher {
  readonly method = "firecrawl" as const;
  constructor(
    private opts: {
      apiKey: string | undefined;
      budget: CreditBudget;
      proxy?: FirecrawlProxy;
      maxAgeMs?: number;
      jsonExtraCredits?: number;
      baseUrl?: string;
      fetchImpl?: typeof fetch;
    },
  ) {}

  available() {
    return this.opts.apiKey ? { ok: true as const } : { ok: false as const, reason: "FIRECRAWL_API_KEY não definida" };
  }

  private estimate(req: FetchRequest) {
    const proxyCost = this.opts.proxy === "stealth" ? 5 : 1;
    return proxyCost + (req.extract ? this.opts.jsonExtraCredits ?? 4 : 0);
  }

  async fetch(req: FetchRequest): Promise<FetchResult> {
    const fail = (kind: FailureKind, message: string, status?: number): FetchResult => ({ ok: false, method: this.method, url: req.url, kind, message, status });
    if (!this.opts.apiKey) return fail("missing_credentials", "FIRECRAWL_API_KEY não definida");
    const estimate = this.estimate(req);
    if (!this.opts.budget.canSpend(estimate)) return fail("budget_exceeded", `Orçamento de ${this.opts.budget.limit} créditos atingido`);

    const formats: unknown[] = ["rawHtml"];
    if (req.extract) formats.push({ type: "json", schema: req.extract.schema, prompt: req.extract.prompt });
    const fetchImpl = this.opts.fetchImpl ?? fetch;
    try {
      const res = await fetchImpl(`${this.opts.baseUrl ?? "https://api.firecrawl.dev"}/v2/scrape`, {
        method: "POST",
        signal: AbortSignal.timeout(90_000),
        headers: { Authorization: `Bearer ${this.opts.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          url: req.url,
          formats,
          proxy: this.opts.proxy ?? "basic",
          onlyMainContent: false,
          maxAge: this.opts.maxAgeMs ?? 3_600_000,
          blockAds: true,
          location: { country: "IE", languages: ["en-IE"] },
        }),
      });
      if (res.status === 401 || res.status === 403) return fail("missing_credentials", `Firecrawl recusou a chave (HTTP ${res.status})`, res.status);
      if (res.status === 402) return fail("budget_exceeded", "Conta Firecrawl sem créditos (HTTP 402)", 402);
      if (res.status === 429) return fail("rate_limited", "Firecrawl: limite de requisições", 429);
      const body = (await res.json().catch(() => ({}))) as FirecrawlResponse;
      if (!res.ok || !body.success || !body.data) {
        this.opts.budget.spend(1);
        return fail("http_error", `Firecrawl: ${body.error ?? `HTTP ${res.status}`}`, res.status);
      }
      const credits = body.data.metadata?.creditsUsed ?? estimate;
      this.opts.budget.spend(credits);
      const html = body.data.rawHtml ?? body.data.html ?? "";
      const status = body.data.metadata?.statusCode ?? 200;
      const finalUrl = body.data.metadata?.url ?? body.data.metadata?.sourceURL ?? req.url;
      const kind = classifyResponse(status, html, finalUrl);
      if (kind) return { ...(fail(kind, `Site respondeu HTTP ${status} ao Firecrawl (proxy ${this.opts.proxy ?? "basic"})${kind === "antibot_challenge" && challengeVendor(html) ? ` — desafio ${challengeVendor(html)}` : ""}`, status) as FetchFail), body: html.slice(0, 500_000) };
      return { ok: true, method: this.method, url: req.url, finalUrl, status, html, extracted: body.data.json, creditsUsed: credits };
    } catch (e) {
      return fail(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network", String(e instanceof Error ? e.message : e));
    }
  }
}
