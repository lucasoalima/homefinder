import { cacheEligiblePhotos } from "@/photos/service";
import { like } from "drizzle-orm";
import { getDb } from "@/db/client";
import { appState } from "@/db/schema";
import { log } from "@/lib/log";
import { enrichGeo } from "@/geo/enrich";
import { createGeoDeps } from "@/geo/factory";
import { anthropicFromEnv } from "@/ai/anthropic";
import { analyzePending } from "@/ai/vision";
import { runNotifications } from "@/notify/digest";
import { notifiersFromEnv } from "@/notify/channels";
import { LOCK_STALE_MS } from "./runner";
import { createJob, enabledSourceKeys, reapStaleJobs, runJob, runningJob } from "./jobs";

export const collectableKeys = () => enabledSourceKeys(getDb());

/** Depois da coleta: localização/trajeto → (opcional) análise de fotos → notificações. */
async function afterCollection() {
  // Fotos primeiro: são o que mais faz falta na lista. Guarda as dos anúncios que passam nos critérios.
  await cacheEligiblePhotos(getDb()).catch((e) => log("error", "photo cache failed", { message: String(e) }));
  await enrichGeo(getDb(), createGeoDeps()).catch((e) => log("error", "geo enrichment failed", { message: String(e) }));
  const ai = anthropicFromEnv();
  if (ai && process.env.AUTO_ANALYZE_PHOTOS === "1") await analyzePending(getDb(), ai).catch((e) => log("error", "photo analysis failed", { message: String(e) }));
  const n = await runNotifications(getDb(), notifiersFromEnv()).catch((e) => ({ sent: 0, items: 0, errors: [String(e)] }));
  if (n.items) log("info", "notifications", n);
}

/** "Buscar imóveis": cria a tarefa e roda em segundo plano. Devolve o id para a tela de progresso. */
export function startSearch(keys: string[] = collectableKeys()): number {
  const db = getDb();
  const existing = runningJob(db);
  if (existing) return existing.id;
  const job = createJob(db, keys);
  void runJob(db, job.id, afterCollection);
  return job.id;
}

/** Usado pelo agendador e pela linha de comando: mesma tarefa, aguardando o fim. */
export async function collectAll(keys: string[] = collectableKeys()) {
  const db = getDb();
  const job = createJob(db, keys);
  await runJob(db, job.id, afterCollection);
  return job.id;
}

/** Compatibilidade com a tela de fontes. */
export function startCollection(keys: string[]) {
  return startSearch(keys);
}

export function runningSources(): string[] {
  reapStaleJobs(getDb());
  const cutoff = Date.now() - LOCK_STALE_MS;
  return getDb().select().from(appState).where(like(appState.key, "run_lock:%")).all()
    .filter((r) => new Date(r.value).getTime() > cutoff)
    .map((r) => r.key.replace("run_lock:", ""));
}
