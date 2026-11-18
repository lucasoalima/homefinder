import "@/lib/load-env";
/**
 * Guarda as fotos localmente:
 *   npm run photos:cache            → anúncios que passam nos critérios (mesmo passo do fim da busca)
 *   npm run photos:cache -- 33 106  → anúncios específicos (id do app)
 */
import { getDb, runMigrations } from "@/db/client";
import { cacheEligiblePhotos, cachePhotosFor } from "./service";

async function main() {
  const db = getDb();
  runMigrations(db);
  const ids = process.argv.slice(2).map(Number).filter(Number.isFinite);
  const onProgress = (m: string) => console.log(m);
  console.log("Guardando fotos (cada imóvel leva 1–2 minutos; pode deixar rodando)…");
  const r = ids.length ? await cachePhotosFor(db, ids, { onProgress }) : await cacheEligiblePhotos(db, { onProgress });
  console.log(r.skippedNoKey ? "FIRECRAWL_API_KEY não definida." : `Fotos guardadas: ${r.saved} · falhas: ${r.failed} · anúncios: ${r.listings} · créditos: ${r.credits}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
