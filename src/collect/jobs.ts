import { displayUrl } from "@/photos/store";
import { and, desc, eq, gte, inArray, isNull } from "drizzle-orm";
import type { DB } from "@/db/client";
import { appState, listings, photos, searchJobSources, searchJobs, sourceRuns, sources } from "@/db/schema";
import { evaluateEligibility } from "@/domain/eligibility";
import { log } from "@/lib/log";
import { createFetchers, runBudget } from "./factory";
import { runSource } from "./runner";
import { SOURCE_CONFIGS, getSourceConfig } from "./sources.config";

/** Fontes que entram em "Buscar imóveis": configuradas com URL de busca e ligadas na tela de fontes. */
export function enabledSourceKeys(db: DB): string[] {
  const on = new Set(db.select().from(sources).where(eq(sources.enabled, true)).all().map((s) => s.key));
  return Object.entries(SOURCE_CONFIGS).filter(([k, c]) => c.searchUrls.length && on.has(k)).map(([k]) => k);
}

export function createJob(db: DB, keys: string[]) {
  const job = db.insert(searchJobs).values({}).returning().get();
  for (const sourceKey of keys) db.insert(searchJobSources).values({ jobId: job.id, sourceKey }).run();
  return job;
}

/** Sinal de vida da busca: gravado a cada HEARTBEAT_MS enquanto o processo que a executa está vivo. */
export const HEARTBEAT_MS = 15_000;
export const STALE_AFTER_MS = 90_000;
const hbKey = (jobId: number) => `job_heartbeat:${jobId}`;

function beat(db: DB, jobId: number, at = new Date()) {
  db.insert(appState).values({ key: hbKey(jobId), value: at.toISOString() })
    .onConflictDoUpdate({ target: appState.key, set: { value: at.toISOString() } }).run();
}

/**
 * Busca "running" cujo processo morreu (Ctrl+C, servidor reiniciado, computador dormiu) para de dar sinal de vida.
 * Ela é encerrada como "interrompida" — senão a tela fica em "Buscando" para sempre e bloqueia novas buscas.
 * Funciona entre processos (servidor web e `npm run scheduler`), porque o sinal fica no banco.
 */
export function reapStaleJobs(db: DB, now = Date.now()) {
  const running = db.select().from(searchJobs).where(eq(searchJobs.status, "running")).all();
  for (const j of running) {
    const hb = db.select().from(appState).where(eq(appState.key, hbKey(j.id))).get();
    const last = new Date(hb?.value ?? j.startedAt).getTime();
    if (now - last < STALE_AFTER_MS) continue;
    const at = new Date(now).toISOString();
    const message = "Interrompida: o processo que fazia a busca parou (servidor reiniciado ou encerrado). Os imóveis já gravados foram mantidos.";
    // Libera as travas das fontes que essa busca segurava (senão a próxima busca é pulada por 30 min).
    const stuck = db.select().from(searchJobSources).where(and(eq(searchJobSources.jobId, j.id), inArray(searchJobSources.status, ["running", "queued"]))).all();
    for (const s of stuck) {
      db.delete(appState).where(eq(appState.key, `run_lock:${s.sourceKey}`)).run();
      const src = db.select().from(sources).where(eq(sources.key, s.sourceKey)).get();
      if (src) db.update(sourceRuns).set({ status: "failed", message, finishedAt: at }).where(and(eq(sourceRuns.sourceId, src.id), eq(sourceRuns.status, "running"))).run();
    }
    db.update(searchJobSources).set({ status: "failed", phase: null, message, finishedAt: at })
      .where(and(eq(searchJobSources.jobId, j.id), inArray(searchJobSources.status, ["running", "queued"]))).run();
    db.update(searchJobs).set({ status: "failed", message, finishedAt: at }).where(eq(searchJobs.id, j.id)).run();
    log("warn", "stale search job closed", { jobId: j.id, lastHeartbeat: hb?.value ?? null });
  }
}

export function runningJob(db: DB) {
  reapStaleJobs(db);
  return db.select().from(searchJobs).where(eq(searchJobs.status, "running")).orderBy(desc(searchJobs.id)).get() ?? null;
}

/** Executa a busca: fonte por fonte, gravando progresso e resultados conforme chegam. Falha numa fonte não para as outras. */
export async function runJob(db: DB, jobId: number, after?: () => Promise<void>) {
  beat(db, jobId);
  const hb = setInterval(() => { try { beat(db, jobId); } catch { /* banco ocupado: tenta no próximo ciclo */ } }, HEARTBEAT_MS);
  hb.unref?.();
  try {
    await runJobSources(db, jobId, after);
  } finally {
    clearInterval(hb);
    db.delete(appState).where(eq(appState.key, hbKey(jobId))).run();
  }
}

async function runJobSources(db: DB, jobId: number, after?: () => Promise<void>) {
  const rows = db.select().from(searchJobSources).where(eq(searchJobSources.jobId, jobId)).all();
  for (const row of rows) {
    const set = (patch: Partial<typeof row>) => db.update(searchJobSources).set(patch).where(eq(searchJobSources.id, row.id)).run();
    set({ status: "running", startedAt: new Date().toISOString(), phase: "Iniciando" });
    const cfg = getSourceConfig(row.sourceKey);
    const budget = runBudget();
    const fetchers = createFetchers(cfg, budget);
    try {
      const rep = await runSource(db, row.sourceKey, {
        fetchers, config: cfg, creditsUsed: () => budget.used,
        report: (p) => set(Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined))),
      });
      set({ status: rep.status, message: rep.message, phase: null, finishedAt: new Date().toISOString(), found: rep.found, method: rep.methodsUsed.join("+") || null });
    } catch (e) {
      set({ status: "failed", message: e instanceof Error ? e.message : String(e), phase: null, finishedAt: new Date().toISOString() });
      log("error", "job source failed", { jobId, source: row.sourceKey, message: String(e) });
    } finally {
      await fetchers.playwright?.close?.();
    }
  }
  try {
    await after?.();
  } catch (e) {
    log("error", "post-collection steps failed", { jobId, message: String(e) });
  }
  db.update(searchJobs).set({ status: "done", finishedAt: new Date().toISOString() }).where(eq(searchJobs.id, jobId)).run();
}

export interface JobView {
  job: typeof searchJobs.$inferSelect;
  sources: (typeof searchJobSources.$inferSelect & { name: string })[];
  results: { id: number; title: string; price: number | null; neighbourhood: string | null; url: string | null; photo: string | null; eligible: boolean; isNew: boolean; bedrooms: number | null; propertyType: string }[];
}

export function jobView(db: DB, jobId: number): JobView | null {
  reapStaleJobs(db);
  const job = db.select().from(searchJobs).where(eq(searchJobs.id, jobId)).get();
  if (!job) return null;
  const rows = db.select().from(searchJobSources).where(eq(searchJobSources.jobId, jobId)).all();
  const srcs = db.select().from(sources).where(inArray(sources.key, rows.map((r) => r.sourceKey).concat("__none"))).all();
  const ids = srcs.map((s) => s.id);
  const found = ids.length
    ? db.select().from(listings).where(and(inArray(listings.sourceId, ids), gte(listings.lastCheckedAt, job.startedAt), isNull(listings.duplicateOfId), eq(listings.isSample, false))).orderBy(desc(listings.id)).limit(300).all()
    : [];
  const ph = found.length ? db.select().from(photos).where(and(inArray(photos.listingId, found.map((l) => l.id)), eq(photos.embedAllowed, true))).orderBy(photos.position).all() : [];
  const firstPhoto = new Map<number, string>();
  for (const p of ph) if (!firstPhoto.has(p.listingId)) firstPhoto.set(p.listingId, displayUrl(p.url));
  return {
    job,
    sources: rows.map((r) => ({ ...r, name: srcs.find((s) => s.key === r.sourceKey)?.name ?? r.sourceKey })),
    results: found
      .map((l) => ({
        id: l.id, title: l.title, price: l.priceMonthly, neighbourhood: l.neighbourhood, url: l.canonicalUrl,
        photo: firstPhoto.get(l.id) ?? null, eligible: evaluateEligibility(l).eligible && l.availabilityStatus !== "removed",
        isNew: l.firstSeenAt >= job.startedAt, bedrooms: l.bedrooms, propertyType: l.propertyType,
      }))
      .sort((a, b) => Number(b.eligible) - Number(a.eligible) || (a.price ?? 1e9) - (b.price ?? 1e9)),
  };
}
