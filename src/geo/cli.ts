import "@/lib/load-env";
import { createDb, runMigrations } from "@/db/client";
import { enrichGeo } from "./enrich";
import { createGeoDeps } from "./factory";

async function main() {
  const db = createDb(process.env.DATABASE_PATH ?? "./data/app.db");
  runMigrations(db);
  const deps = createGeoDeps();
  if (!deps.routing) console.log("Aviso: GOOGLE_ROUTES_API_KEY ausente — tempos de trajeto não serão calculados.");
  const s = await enrichGeo(db, deps);
  console.log(`Escola: ${s.school ? `${s.school.lat.toFixed(5)}, ${s.school.lng.toFixed(5)} — ${s.school.label}` : "não localizada"}`);
  console.log(`Geocodificados: ${s.geocoded} (sem resultado: ${s.geocodeMisses}) · Transporte próximo: ${s.stops} · Trajetos: ${s.commutes} (sem rota: ${s.commuteMisses})`);
  if (s.errors.length) console.log(`Erros (${s.errors.length}):\n- ${s.errors.slice(0, 10).join("\n- ")}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
