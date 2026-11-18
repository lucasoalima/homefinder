import "@/lib/load-env";
import { collectAll } from "@/collect/service";
import { log } from "@/lib/log";
import { lastScheduledRun, scheduleFromEnv, startScheduler } from "./scheduler";

/** Agendador sem o servidor web: `npm run scheduler` (deixe o terminal aberto). */
if (!scheduleFromEnv()) process.env.SCHEDULER_ENABLED = "1";
log("info", "standalone scheduler", { lastRun: lastScheduledRun() });
startScheduler(async () => { await collectAll(); });
setInterval(() => undefined, 1 << 30);
