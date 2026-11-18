export type FetchMethod = "http" | "firecrawl" | "playwright";

/**
 * Tipos de falha deliberadamente separados (briefing revisado):
 *  - network / http_error / not_found / timeout: limitação técnica — tentar outro método
 *  - antibot_challenge: o site serviu um desafio anti-bot a ESTE método — tentar outro método
 *  - rate_limited: reduzir frequência
 *  - auth_required: conteúdo atrás de login — não contornamos
 *  - robots_disallowed: política declarada no robots.txt (configurável por fonte)
 *  - missing_credentials / budget_exceeded: configuração local
 */
export type FailureKind =
  | "network" | "timeout" | "http_error" | "not_found" | "antibot_challenge" | "rate_limited"
  | "auth_required" | "robots_disallowed" | "missing_credentials" | "budget_exceeded" | "not_configured";

export interface FetchRequest {
  url: string;
  /** Extração estruturada por LLM (só Firecrawl). */
  extract?: { schema: Record<string, unknown>; prompt: string };
}

export interface FetchOk {
  ok: true;
  method: FetchMethod;
  url: string;
  finalUrl: string;
  status: number;
  html: string;
  extracted?: unknown;
  creditsUsed: number;
}
export interface FetchFail {
  ok: false;
  method: FetchMethod;
  url: string;
  kind: FailureKind;
  status?: number;
  message: string;
  /** Corpo devolvido pelo site junto com a falha (ex.: página de desafio), para salvar em data/snapshots/. */
  body?: string;
}
export type FetchResult = FetchOk | FetchFail;

export interface Fetcher {
  readonly method: FetchMethod;
  available(): { ok: true } | { ok: false; reason: string };
  fetch(req: FetchRequest): Promise<FetchResult>;
  close?(): Promise<void>;
}

/** Tenta os métodos em ordem; devolve o primeiro sucesso e todas as falhas anteriores. */
export type FetchChain = (req: FetchRequest) => Promise<{ result: FetchResult; attempts: FetchFail[] }>;
