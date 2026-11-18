/** Só roda no runtime Node.js (better-sqlite3, Playwright e fs não existem no runtime Edge). */
import { startScheduler } from "./schedule/scheduler";
import { collectAll } from "./collect/service";

startScheduler(async () => { await collectAll(); });
