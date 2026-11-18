/**
 * Validação REAL do conector do Daft (rede de verdade, sem simulação):
 *   npm run validate:daft                       → Dún Laoghaire, 3 anúncios abertos
 *   npm run validate:daft -- glenageary-dublin 5
 * Busca a página real, abre anúncios reais, imprime o que foi extraído e diz PASSOU/FALHOU
 * pelo critério: preço, endereço, foto e link. Salva o HTML em data/snapshots/ para diagnóstico.
 * Não grava nada no banco — para isso use o botão "Buscar imóveis" ou `npm run collect daft`.
 */
import "@/lib/load-env";
import fs from "node:fs";
import path from "node:path";
import { normalizeRawListing } from "@/domain/normalize";
import { parseDaftDetail, parseDaftSearch, pageUrl } from "./connectors/daft";
import { CreditBudget } from "./fetchers/firecrawl";
import { createFetchers } from "./factory";
import { describeRobots, fetchRobots } from "./robots";
import { getSourceConfig } from "./sources.config";
import type { FetchMethod, FetchResult } from "./types";

const area = process.argv[2] ?? "dun-laoghaire-dublin";
const detailCount = Number(process.argv[3] ?? 3);
const dir = path.resolve("data/snapshots");
fs.mkdirSync(dir, { recursive: true });

async function main() {
  const cfg = getSourceConfig("daft");
  const fetchers = createFetchers(cfg, new CreditBudget(20));
  const searchUrl = pageUrl(`https://www.daft.ie/property-for-rent/${area}`, 0);
  console.log(`\n▶ Daft — busca real em ${searchUrl}\n`);

  const robots = await fetchRobots("https://www.daft.ie");
  console.log(`robots.txt: ${describeRobots(robots, searchUrl)}`);
  console.log(`navegador: ${process.env.PLAYWRIGHT_DISABLED === "1" ? "desligado" : `${process.env.PLAYWRIGHT_HEADLESS === "false" ? "visível" : "headless"}${process.env.PLAYWRIGHT_CHANNEL ? `, ${process.env.PLAYWRIGHT_CHANNEL}` : ", Chromium do Playwright"}${process.env.PLAYWRIGHT_PROFILE_DIR ? `, perfil ${process.env.PLAYWRIGHT_PROFILE_DIR}` : ""}`}`);

  let search: FetchResult | null = null;
  for (const m of cfg.methods as FetchMethod[]) {
    const f = fetchers[m];
    if (!f) continue;
    const a = f.available();
    if (!a.ok) { console.log(`  ${m}: indisponível (${a.reason})`); continue; }
    const t0 = Date.now();
    const r = await f.fetch({ url: searchUrl });
    console.log(`  ${m}: ${r.ok ? `OK HTTP ${r.status}, ${(r.html.length / 1024).toFixed(0)} KB` : `${r.kind} — ${r.message}`} (${Date.now() - t0} ms)`);
    if (!r.ok && r.body) {
      const file = `daft-search-${area}.FALHA-${m}.html`;
      fs.writeFileSync(path.join(dir, file), r.body);
      console.log(`     resposta salva em data/snapshots/${file}`);
    }
    if (r.ok) { search = r; break; }
  }
  if (!search?.ok) { await fetchers.playwright?.close?.(); console.log("\n✗ FALHOU: nenhum método obteve a página de busca."); process.exitCode = 1; return; }
  fs.writeFileSync(path.join(dir, `daft-search-${area}.html`), search.html);

  const { listings, extractor } = parseDaftSearch(search.html);
  const withPrice = listings.filter((l) => l.priceText);
  console.log(`\nExtrator: ${extractor} · ${listings.length} anúncios na página 1 · ${withPrice.length} com preço`);
  if (!listings.length) { await fetchers.playwright?.close?.(); console.log(`\n✗ FALHOU: página obtida, mas nenhum anúncio extraído. Envie data/snapshots/daft-search-${area}.html para ajuste.`); process.exitCode = 1; return; }

  const sample = [...withPrice].sort((a, b) => (normalizeRawListing(a).priceMonthly ?? 9e9) - (normalizeRawListing(b).priceMonthly ?? 9e9)).slice(0, detailCount);
  const rows: Record<string, string>[] = [];
  let pass = 0;
  for (const [i, raw] of sample.entries()) {
    const f = fetchers[search.method]!;
    await new Promise((r) => setTimeout(r, 2000));
    const d = await f.fetch({ url: raw.url });
    if (!d.ok) { rows.push({ "#": String(i + 1), erro: `${d.kind}: ${d.message}`, link: raw.url }); continue; }
    fs.writeFileSync(path.join(dir, `daft-detail-${raw.externalId}.html`), d.html);
    const n = normalizeRawListing(parseDaftDetail(d.html, raw, d.finalUrl));
    const ok = !!n.priceMonthly && !!n.addressLine && n.photoUrls.length > 0 && !!n.canonicalUrl;
    if (ok) pass++;
    rows.push({
      "#": String(i + 1), ok: ok ? "✓" : "✗", preço: n.priceMonthly ? `€${n.priceMonthly}` : "—",
      endereço: (n.addressLine ?? "—").slice(0, 45), bairro: n.neighbourhood ?? "—", tipo: `${n.propertyType}${n.bedrooms !== null ? ` ${n.bedrooms}q` : ""}`,
      fotos: String(n.photoUrls.length), pets: n.petPolicy, mobília: n.furnished === null ? "?" : n.furnished ? "sim" : "não",
      coords: n.lat ? `${n.lat.toFixed(4)},${n.lng!.toFixed(4)}` : "—", disponível: n.availableFrom ?? "—", link: n.canonicalUrl,
    });
  }
  await fetchers.playwright?.close?.();
  console.log("");
  console.table(rows);
  const verdict = pass > 0;
  console.log(`\n${verdict ? "✓ PASSOU" : "✗ FALHOU"}: ${pass}/${sample.length} anúncios com preço, endereço, foto e link (método: ${search.method}, extrator: ${extractor}).`);
  console.log(`HTML salvo em ${dir} — se algo vier faltando, esses arquivos mostram exatamente o que o site entregou.\n`);
  if (!verdict) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
