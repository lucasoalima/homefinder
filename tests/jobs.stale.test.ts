import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createDb, runMigrations, type DB } from "@/db/client";
import { appState, searchJobSources, searchJobs, sources } from "@/db/schema";
import { seed } from "@/db/seed";
import { createJob, jobView, reapStaleJobs, runJob, runningJob, STALE_AFTER_MS } from "@/collect/jobs";

let db: DB;
beforeEach(() => { db = createDb(":memory:"); runMigrations(db); });

describe("busca interrompida (servidor reiniciado no meio)", () => {
  it("busca sem sinal de vida é encerrada como interrompida e não bloqueia uma nova", () => {
    const job = createJob(db, ["daft"]);
    db.update(searchJobSources).set({ status: "running", phase: "Buscando monkstown-dublin" }).where(eq(searchJobSources.jobId, job.id)).run();
    const old = new Date(Date.now() - STALE_AFTER_MS - 1000).toISOString();
    db.insert(appState).values({ key: `job_heartbeat:${job.id}`, value: old }).run();

    expect(runningJob(db)).toBeNull();
    const v = jobView(db, job.id)!;
    expect(v.job.status).toBe("failed");
    expect(v.job.message).toMatch(/Interrompida/);
    expect(v.sources[0]).toMatchObject({ status: "failed", phase: null });
  });

  it("libera a trava da fonte deixada pela busca interrompida", () => {
    seed(db);
    expect(db.select().from(sources).where(eq(sources.key, "daft")).get()).toBeTruthy();
    const job = createJob(db, ["daft"]);
    db.update(searchJobSources).set({ status: "running" }).where(eq(searchJobSources.jobId, job.id)).run();
    const old = new Date(Date.now() - STALE_AFTER_MS - 1000).toISOString();
    db.insert(appState).values([{ key: `job_heartbeat:${job.id}`, value: old }, { key: "run_lock:daft", value: old }]).run();
    reapStaleJobs(db);
    expect(db.select().from(appState).where(eq(appState.key, "run_lock:daft")).get()).toBeUndefined();
  });

  it("busca com sinal de vida recente continua 'running' (não é encerrada por engano)", () => {
    const job = createJob(db, ["daft"]);
    db.insert(appState).values({ key: `job_heartbeat:${job.id}`, value: new Date().toISOString() }).run();
    reapStaleJobs(db);
    expect(runningJob(db)?.id).toBe(job.id);
  });

  it("runJob grava o sinal de vida enquanto roda e o remove ao terminar", async () => {
    const job = createJob(db, []);
    let seen: string | undefined;
    await runJob(db, job.id, async () => { seen = db.select().from(appState).where(eq(appState.key, `job_heartbeat:${job.id}`)).get()?.value; });
    expect(seen).toBeTruthy();
    expect(db.select().from(appState).where(eq(appState.key, `job_heartbeat:${job.id}`)).get()).toBeUndefined();
    expect(db.select().from(searchJobs).where(eq(searchJobs.id, job.id)).get()?.status).toBe("done");
  });
});
