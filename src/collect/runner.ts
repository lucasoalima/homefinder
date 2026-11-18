import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import { appState, listings, sourceRuns, sources } from "@/db/schema";
import { log } from "@/lib/log";
import { myhomeConnector } from "./connectors/myhome";
import { daftConnector } from "./connectors/daft";
import { genericConnector } from "./connectors/generic";
import type { Connector, ConnectorContext, RawInput } from "./connectors/types";
import { FAILURE_LABEL } from "./diagnose";
import { addStats, emptyStats, ingestBatch, markMissing, type IngestStats } from "./ingest";
import { fetchRobots, isAllowed, type RobotsRules } from "./robots";
import { getSourceConfig, type SourceConfig } from "./sources.config";
import type { FetchChain, FetchFail, FetchMethod, Fetcher, FetchRequest, FetchResult } from "./types";

export const CONNECTORS: Record<SourceConfig["connector"], Connector> = { daft: daftConnector, generic: genericConnector, myhome: myhomeConnector };

export interface RunDeps {
  fetchers: Partial<Record<FetchMethod, Fetcher>>;
  robots?: (origin: string) => Promise<RobotsRules>;
  sleep?: (ms: number) => Promise<void>;
  config?: SourceConfig;
  creditsUsed?: () => number;
  /** Progresso em tempo real (tarefa de busca na interface). */
  report?: (p: { phase?: string; found?: number; created?: number; updated?: number; detailsDone?: number; detailsTotal?: number; method?: string }) => void;
  maxPriceForDetails?: number;
}

export interface RunReport {
  source: string;
  status: "ok" | "partial" | "blocked" | "failed" | "skipped";
  message: string;
  found: number;
  pagesFetched: number;
  methodsUsed: FetchMethod[];
  extractor: string;
  stats?: IngestStats;
  failures: { method: FetchMethod; url: string; kind: string; message: string }[];
  creditsUsed: number;
}

const STOP_KINDS = new Set(["not_found", "auth_required", "robots_disallowed"]);
const realSleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Monta a cadeia de métodos com robots.txt, atraso entre requisições e "método fixo" após o 1º sucesso. */
export function buildChain(cfg: SourceConfig, deps: RunDeps) {
  const robotsCache = new Map<string, Promise<RobotsRules>>();
  const getRobots = (origin: string) => {
    if (!robotsCache.has(origin)) robotsCache.set(origin, (deps.robots ?? fetchRobots)(origin));
    return robotsCache.get(origin)!;
  };
  const sleep = deps.sleep ?? realSleep;
  let preferred: FetchMethod | null = null;
  let requests = 0;

  const usable = (m: FetchMethod) => {
    const f = deps.fetchers[m];
    return !!f && f.available().ok;
  };

  const fetchWith = async (method: FetchMethod, req: FetchRequest): Promise<FetchResult> => {
    const f = deps.fetchers[method];
    if (!f) return { ok: false, method, url: req.url, kind: "not_configured", message: `${method} não habilitado` };
    const avail = f.available();
    if (!avail.ok) return { ok: false, method, url: req.url, kind: "missing_credentials", message: avail.reason };
    if (cfg.respectRobots) {
      const rules = await getRobots(new URL(req.url).origin);
      const verdict = isAllowed(rules, req.url);
      if (!verdict.allowed) return { ok: false, method, url: req.url, kind: "robots_disallowed", message: `robots.txt — ${verdict.rule}` };
      if (requests > 0) await sleep(Math.max(cfg.delayMs, (verdict.crawlDelay ?? 0) * 1000));
    } else if (requests > 0) await sleep(cfg.delayMs);
    requests++;
    return f.fetch(req);
  };

  const chain: FetchChain = async (req) => {
    const order = preferred ? [preferred, ...cfg.methods.filter((m) => m !== preferred)] : cfg.methods;
    const attempts: FetchFail[] = [];
    for (const m of order) {
      if (!usable(m)) continue;
      const r = await fetchWith(m, req);
      if (r.ok) { preferred = m; return { result: r, attempts }; }
      attempts.push(r);
      if (STOP_KINDS.has(r.kind)) break; // outro método não resolve URL errada, login ou política
    }
    const result: FetchResult = attempts.pop() ?? { ok: false, method: cfg.methods[0], url: req.url, kind: "not_configured", message: "Nenhum método disponível" };
    return { result, attempts };
  };

  return { chain, fetchWith, canUse: usable };
}

/**
 * Trava por fonte com sinal de vida: renovada a cada LOCK_REFRESH_MS enquanto a coleta roda.
 * Se o processo morre (Ctrl+C, servidor reiniciado), a trava vence em LOCK_STALE_MS — antes ficava 30 min
 * bloqueando novas buscas e mostrando "Ver busca em andamento".
 */
export const LOCK_REFRESH_MS = 15_000;
export const LOCK_STALE_MS = 90_000;
const touchLock = (db: DB, k: string) =>
  db.insert(appState).values({ key: k, value: new Date().toISOString() }).onConflictDoUpdate({ target: appState.key, set: { value: new Date().toISOString() } }).run();

function acquireLock(db: DB, key: string) {
  const k = `run_lock:${key}`;
  const row = db.select().from(appState).where(eq(appState.key, k)).get();
  if (row && Date.now() - new Date(row.value).getTime() < LOCK_STALE_MS) return false;
  touchLock(db, k);
  return true;
}
const releaseLock = (db: DB, key: string) => db.delete(appState).where(eq(appState.key, `run_lock:${key}`)).run();

export async function runSource(db: DB, key: string, deps: RunDeps): Promise<RunReport> {
  const source = db.select().from(sources).where(eq(sources.key, key)).get();
  if (!source) throw new Error(`Fonte desconhecida: ${key}`);
  const cfg = deps.config ?? getSourceConfig(key);
  const base: RunReport = { source: key, status: "skipped", message: "", found: 0, pagesFetched: 0, methodsUsed: [], extractor: "none", failures: [], creditsUsed: 0 };

  if (!cfg.searchUrls.length) {
    const r = { ...base, message: FAILURE_LABEL.not_configured };
    db.update(sources).set({ lastRunAt: new Date().toISOString(), lastRunStatus: `skipped: ${r.message}` }).where(eq(sources.id, source.id)).run();
    return r;
  }
  if (!acquireLock(db, key)) return { ...base, message: "Já existe uma coleta em andamento para esta fonte" };

  const lockTimer = setInterval(() => { try { touchLock(db, `run_lock:${key}`); } catch { /* tenta no próximo ciclo */ } }, LOCK_REFRESH_MS);
  lockTimer.unref?.();
  const run = db.insert(sourceRuns).values({ sourceId: source.id, status: "running" }).returning().get();
  const failures: FetchFail[] = [];
  try {
    const { chain, fetchWith, canUse } = buildChain(cfg, deps);
    const stats = emptyStats();
    const seen = new Set<string>();
    let found = 0;
    const save = (raws: RawInput[]) => {
      const r = ingestBatch(db, source, raws);
      addStats(stats, r.stats);
      r.seen.forEach((id) => seen.add(id));
      deps.report?.({ found, created: stats.created, updated: stats.updated });
    };
    const ctx: ConnectorContext = {
      config: cfg, fetch: chain, fetchWith, canUse,
      progress: (phase) => deps.report?.({ phase }),
      // Cada página de resultados é gravada na hora: os imóveis aparecem enquanto a busca continua.
      onBatch: (raws) => { found += raws.length; save(raws); },
    };
    const connector = CONNECTORS[cfg.connector];
    const discovery = await connector.discover(ctx);
    failures.push(...discovery.failures);
    if (!found && discovery.listings.length) { found = discovery.listings.length; save(discovery.listings); }
    deps.report?.({ method: discovery.methodsUsed.join("+") });

    // Abre os anúncios: novos ou ainda sem descrição, e só os que podem caber no teto de aluguel.
    const known = new Map(
      db.select({ externalId: listings.externalId, description: listings.description }).from(listings).where(eq(listings.sourceId, source.id)).all()
        .map((r) => [r.externalId, r.description]),
    );
    const maxPrice = deps.maxPriceForDetails ?? 2200;
    const priceOf = (r: RawInput) => { const m = r.priceText?.match(/[\d,]+/); return m ? Number(m[0].replace(/,/g, "")) * (/week/i.test(r.priceText ?? "") ? 52 / 12 : 1) : null; };
    const todo = connector.enrich
      ? discovery.listings.filter((r) => !known.get(r.externalId) && ((priceOf(r) ?? 0) < maxPrice)).slice(0, cfg.maxDetailPerRun)
      : [];
    deps.report?.({ detailsTotal: todo.length, detailsDone: 0 });
    for (const [i, raw] of todo.entries()) {
      deps.report?.({ phase: `Abrindo anúncio ${i + 1} de ${todo.length}` });
      const e = await connector.enrich!(raw, ctx);
      failures.push(...e.failures);
      if (e.raw) save([e.raw]);
      deps.report?.({ detailsDone: i + 1 });
    }
    if (discovery.complete) stats.removed += markMissing(db, source, [...seen], new Date().toISOString());

    const okFetches = discovery.pagesFetched;
    const blockedOnly = okFetches === 0 && failures.length > 0 && failures.every((f) => ["antibot_challenge", "auth_required", "robots_disallowed"].includes(f.kind));
    const status: RunReport["status"] =
      okFetches === 0 ? (blockedOnly ? "blocked" : "failed")
      : discovery.listings.length === 0 ? "partial"
      : failures.length ? "partial" : "ok";
    const kinds = [...new Set(failures.map((f) => FAILURE_LABEL[f.kind]))];
    const message =
      status === "ok" || status === "partial"
        ? `${discovery.listings.length} anúncios (${stats.created} novos, ${stats.updated} alterados) via ${discovery.methodsUsed.join("+") || "—"} / ${discovery.extractor}${kinds.length ? `. Avisos: ${kinds.join("; ")}` : ""}`
        : kinds.join("; ") || "Sem resposta";
    const creditsUsed = deps.creditsUsed?.() ?? 0;
    db.update(sourceRuns).set({
      finishedAt: new Date().toISOString(), status, found: discovery.listings.length, created: stats.created, updated: stats.updated,
      unchanged: stats.unchanged, creditsUsed, message, errors: failures.slice(0, 50).map((f) => `[${f.method}] ${f.kind}: ${f.message} — ${f.url}`),
    }).where(eq(sourceRuns.id, run.id)).run();
    db.update(sources).set({ lastRunAt: new Date().toISOString(), lastRunStatus: `${status}: ${message}` }).where(eq(sources.id, source.id)).run();
    log("info", "source run finished", { source: key, status, found: discovery.listings.length, ...stats, creditsUsed });
    return {
      ...base, status, message, found: discovery.listings.length, pagesFetched: okFetches, methodsUsed: discovery.methodsUsed,
      extractor: discovery.extractor, stats, failures: failures.map(({ method, url, kind, message }) => ({ method, url, kind, message })), creditsUsed,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    db.update(sourceRuns).set({ finishedAt: new Date().toISOString(), status: "failed", message }).where(eq(sourceRuns.id, run.id)).run();
    db.update(sources).set({ lastRunAt: new Date().toISOString(), lastRunStatus: `failed: ${message}` }).where(eq(sources.id, source.id)).run();
    log("error", "source run crashed", { source: key, message });
    return { ...base, status: "failed", message };
  } finally {
    clearInterval(lockTimer);
    releaseLock(db, key);
  }
}
