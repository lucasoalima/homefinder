import "@/lib/load-env";
import { createDb, runMigrations } from "@/db/client";
import { anthropicFromEnv } from "./anthropic";
import { analyzePending } from "./vision";

async function main() {
  const ai = anthropicFromEnv();
  if (!ai) { console.log("Defina ANTHROPIC_API_KEY no .env"); process.exitCode = 1; return; }
  const db = createDb(process.env.DATABASE_PATH ?? "./data/app.db");
  runMigrations(db);
  const r = await analyzePending(db, ai, Number(process.argv[2] ?? 20));
  console.log(`Analisados: ${r.filter((x) => x.ok).length} · falhas: ${r.filter((x) => !x.ok).length}`);
  for (const x of r.filter((y) => !y.ok)) console.log(`- #${x.id}: ${x.error}`);
}
main();
