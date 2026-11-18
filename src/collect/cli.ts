import "@/lib/load-env";
import fs from "node:fs";
import path from "node:path";
import { createDb, runMigrations } from "@/db/client";
import { ensureSources } from "@/db/seed";
import { createFetchers, runBudget } from "./factory";
import { probeReportMarkdown, probeSource, type ProbeRow } from "./probe";
import { runSource } from "./runner";
import { HOME_PAGES, SOURCE_CONFIGS, getSourceConfig } from "./sources.config";

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const keys = rest.length ? rest : Object.keys(SOURCE_CONFIGS);
  const db = createDb(process.env.DATABASE_PATH ?? "./data/app.db");
  runMigrations(db);
  ensureSources(db);

  if (cmd === "probe") {
    const rows: ProbeRow[] = [];
    for (const key of keys.filter((k) => SOURCE_CONFIGS[k] || HOME_PAGES[k])) {
      const cfg = getSourceConfig(key);
      const fetchers = createFetchers(cfg, runBudget());
      process.stdout.write(`→ ${key} … `);
      const row = await probeSource(cfg, fetchers);
      await fetchers.playwright?.close?.();
      console.log(row.verdict);
      rows.push(row);
    }
    const dir = path.resolve("data");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "probe-report.md"), probeReportMarkdown(rows));
    fs.writeFileSync(path.join(dir, "probe-report.json"), JSON.stringify(rows, null, 2));
    console.log(`\nRelatório: data/probe-report.md`);
    return;
  }

  if (cmd === "collect") {
    for (const key of keys) {
      const cfg = getSourceConfig(key);
      const budget = runBudget();
      const fetchers = createFetchers(cfg, budget);
      const report = await runSource(db, key, { fetchers, config: cfg, creditsUsed: () => budget.used });
      await fetchers.playwright?.close?.();
      console.log(`${key}: ${report.status} — ${report.message}`);
    }
    return;
  }

  console.log("Uso: npm run probe [fonte...]   |   npm run collect [fonte...]");
  process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
