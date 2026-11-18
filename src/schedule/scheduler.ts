import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { appState } from "@/db/schema";
import { log } from "@/lib/log";

const LAST = "scheduler_last_run";

export interface ScheduleConfig { everyHours: number; startHour: number; endHour: number; timeZone: string }

export function scheduleFromEnv(): ScheduleConfig | null {
  if (process.env.SCHEDULER_ENABLED !== "1") return null;
  const [s, e] = (process.env.COLLECT_HOURS ?? "7-23").split("-").map(Number);
  return { everyHours: Number(process.env.COLLECT_EVERY_HOURS ?? 6), startHour: s, endHour: e, timeZone: process.env.COLLECT_TIMEZONE ?? "Europe/Dublin" };
}

export function localHour(now: Date, timeZone: string) {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now));
}

/** Decide se já é hora: passou o intervalo e está dentro da janela de horário (evita buscar de madrugada). */
export function shouldRun(last: string | null, now: Date, cfg: ScheduleConfig) {
  const h = localHour(now, cfg.timeZone);
  if (h < cfg.startHour || h >= cfg.endHour) return false;
  return !last || now.getTime() - new Date(last).getTime() >= cfg.everyHours * 3_600_000;
}

export function lastScheduledRun() {
  return getDb().select().from(appState).where(eq(appState.key, LAST)).get()?.value ?? null;
}

export function nextRunEstimate(cfg: ScheduleConfig, last: string | null) {
  return last ? new Date(new Date(last).getTime() + cfg.everyHours * 3_600_000) : new Date();
}

let timer: NodeJS.Timeout | null = null;

export function startScheduler(run: () => Promise<void>) {
  const cfg = scheduleFromEnv();
  if (!cfg || timer) return;
  const tick = async () => {
    const last = lastScheduledRun();
    if (!shouldRun(last, new Date(), cfg)) return;
    const now = new Date().toISOString();
    getDb().insert(appState).values({ key: LAST, value: now }).onConflictDoUpdate({ target: appState.key, set: { value: now } }).run();
    log("info", "scheduled collection starting");
    await run().catch((e) => log("error", "scheduled collection failed", { message: String(e) }));
  };
  timer = setInterval(tick, 10 * 60_000);
  setTimeout(tick, 60_000);
  log("info", "scheduler started", { ...cfg });
}
