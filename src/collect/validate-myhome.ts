import "@/lib/load-env";
/**
 * Validação REAL do conector do MyHome (rede de verdade, nada simulado, não grava no banco):
 *   npm run validate:myhome            → testa todas as áreas configuradas + abre 3 anúncios
 *   npm run validate:myhome -- 5       → abre 5 anúncios
 * Salva o HTML de cada página em data/snapshots/myhome-*.html para conferência.
 */
import fs from "node:fs";
import path from "node:path";
import { detectArea } from "@/domain/areas";
import { normalizeRawListing } from "@/domain/normalize";
import { parseMyHomeDetail, parseMyHomeSearch } from "./connectors/myhome";
import { CreditBudget } from "./fetchers/firecrawl";
import { createFetchers } from "./factory";
import { getSourceConfig } from "./sources.config";
import type { FetchMethod, FetchResult, Fetcher } from "./types";
import type { RawInput } from "./connectors/types";

const detailCount = Number(process.argv[2] ?? 3);
const dir = path.resolve("data/snapshots");
fs.mkdirSync(dir, { recursive: true });

async function get(fetchers: Partial<Record<FetchMethod, Fetcher>>, methods: FetchMethod[], url: string): Promise<FetchResult> {
  let last: FetchResult | null = null;
  for (const m of methods) {
    const f = fetchers[m];
    if (!f || !f.available().ok) continue;
    const r = await f.fetch({ url });
    if (r.ok) return r;
    last = r;
  }
  return last ?? { ok: false, method: "http", url, kind: "network", message: "nenhum método disponível" };
}

async function main() {
  const cfg = getSourceConfig("myhome");
  const fetchers = createFetchers(cfg, new CreditBudget(30));
  const found = new Map<string, RawInput>();
  const rows: Record<string, string>[] = [];
  for (const url of cfg.searchUrls) {
    const slug = new URL(url).pathname.replace(/^\/rentals\//, "").replace(/\//g, "_");
    const r = await get(fetchers, cfg.methods, url);
    if (!r.ok) { rows.push({ área: slug, resultado: `${r.kind}: ${r.message}` }); continue; }
    fs.writeFileSync(path.join(dir, `myhome-search-${slug}.html`), r.html);
    const s = parseMyHomeSearch(r.html);
    const inTarget = s.listings.filter((l) => detectArea(`${l.addressText ?? ""} ${l.url}`));
    inTarget.forEach((l) => found.set(l.externalId, l));
    rows.push({
      área: slug, método: r.method, "localidade reconhecida": /-to-rent-in-/.test(url) ? (s.localityRecognized ? "sim" : "NÃO") : "região",
      total: String(s.total ?? "?"), "nesta página": String(s.listings.length), "nos bairros-alvo": String(inTarget.length),
    });
    await new Promise((res) => setTimeout(res, 1500));
  }
  console.log("\n▶ MyHome — buscas reais\n");
  console.table(rows);

  const sample = [...found.values()].sort((a, b) => (normalizeRawListing(a).priceMonthly ?? 9e9) - (normalizeRawListing(b).priceMonthly ?? 9e9)).slice(0, detailCount);
  const detail: Record<string, string>[] = [];
  let pass = 0;
  for (const raw of sample) {
    await new Promise((res) => setTimeout(res, 1500));
    const r = await get(fetchers, cfg.methods, raw.url);
    if (!r.ok) { detail.push({ link: raw.url, erro: `${r.kind}: ${r.message}` }); continue; }
    fs.writeFileSync(path.join(dir, `myhome-detail-${raw.externalId}.html`), r.html);
    const n = normalizeRawListing(parseMyHomeDetail(r.html, raw));
    const ok = !!n.priceMonthly && !!n.addressLine && n.photoUrls.length > 0;
    if (ok) pass++;
    detail.push({
      ok: ok ? "✓" : "✗", preço: n.priceMonthly ? `€${n.priceMonthly}` : "—", endereço: (n.addressLine ?? "—").slice(0, 45), bairro: n.neighbourhood ?? "—",
      tipo: `${n.propertyType}${n.bedrooms !== null ? ` ${n.bedrooms}q` : ""}`, fotos: String(n.photoUrls.length), pets: n.petPolicy,
      descrição: n.description ? `${n.description.length} car.` : "—", coords: n.lat ? `${n.lat.toFixed(4)},${n.lng!.toFixed(4)}` : "—", link: n.canonicalUrl,
    });
  }
  await fetchers.playwright?.close?.();
  console.log(`\n▶ ${found.size} anúncios nos bairros-alvo · abrindo ${sample.length}\n`);
  console.table(detail);
  console.log(`\n${pass > 0 ? "✓ PASSOU" : "✗ FALHOU"}: ${pass}/${sample.length} anúncios com preço, endereço e foto. HTML salvo em data/snapshots/myhome-*.html\n`);
  if (!pass) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exit(1); });
