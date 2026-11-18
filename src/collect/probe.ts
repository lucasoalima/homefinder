import fs from "node:fs";
import path from "node:path";
import { parseDaftSearch } from "./connectors/daft";
import { parseMyHomeSearch } from "./connectors/myhome";
import { fromJsonLd, fromNextData } from "./connectors/generic";
import { FAILURE_LABEL } from "./diagnose";
import { extractLinks } from "./extract/structured";
import { describeRobots, fetchRobots } from "./robots";
import { HOME_PAGES, type SourceConfig } from "./sources.config";
import type { FetchMethod, Fetcher } from "./types";

export interface ProbeRow {
  source: string;
  url: string;
  robots: string;
  results: { method: FetchMethod; outcome: string; status?: number; listings?: number; ms: number }[];
  suggestions?: string[];
  verdict: string;
}

function countListings(cfg: SourceConfig, html: string, finalUrl: string) {
  if (cfg.connector === "daft") return parseDaftSearch(html).listings.length;
  if (cfg.connector === "myhome") return parseMyHomeSearch(html).listings.length;
  const pattern = cfg.listingUrlPattern ? new RegExp(cfg.listingUrlPattern) : null;
  return fromJsonLd(html, cfg.key, finalUrl).length || fromNextData(html, cfg.key, finalUrl).length
    || (pattern ? extractLinks(html, finalUrl).filter((u) => pattern.test(u)).length : 0);
}

/**
 * Testa CADA método isoladamente na primeira URL de busca e registra o resultado bruto.
 * Não grava nada no banco. É o diagnóstico "na prática" de cada fonte.
 */
export async function probeSource(cfg: SourceConfig, fetchers: Partial<Record<FetchMethod, Fetcher>>): Promise<ProbeRow> {
  const url = cfg.searchUrls[0] ?? HOME_PAGES[cfg.key];
  if (!url) return { source: cfg.key, url: "—", robots: "—", results: [], verdict: "Sem URL configurada nem domínio conhecido" };

  const rules = await fetchRobots(new URL(url).origin);
  const robots = describeRobots(rules, url);

  const results: ProbeRow["results"] = [];
  let suggestions: string[] | undefined;
  for (const method of ["http", "firecrawl", "playwright"] as FetchMethod[]) {
    const f = fetchers[method];
    if (!f) continue;
    const avail = f.available();
    if (!avail.ok) { results.push({ method, outcome: `indisponível: ${avail.reason}`, ms: 0 }); continue; }
    const t0 = Date.now();
    const r = await f.fetch({ url });
    const ms = Date.now() - t0;
    // HTML real de cada método em data/snapshots/ — base para escrever/ajustar o conector da fonte.
    const html = r.ok ? r.html : r.body;
    if (html && process.env.PROBE_SNAPSHOTS !== "0") {
      const dir = path.resolve("data/snapshots");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `probe-${cfg.key}-${method}${r.ok ? "" : ".FALHA"}.html`), html);
    }
    if (!r.ok) {
      results.push({ method, outcome: `${FAILURE_LABEL[r.kind]} — ${r.message}`, status: r.status, ms });
      if (r.kind === "missing_credentials" && method === "playwright") continue;
      continue;
    }
    if (!cfg.searchUrls.length) {
      const host = new URL(r.finalUrl).host;
      suggestions = extractLinks(r.html, r.finalUrl)
        .filter((u) => new URL(u).host === host && /(to-?let|letting|rent|rental)/i.test(u) && !/(sale|buy|sell)/i.test(u))
        .slice(0, 6);
      results.push({ method, outcome: "ok (página inicial)", status: r.status, ms });
    } else {
      results.push({ method, outcome: "ok", status: r.status, listings: countListings(cfg, r.html, r.finalUrl), ms });
    }
    if (method === "http" && results.at(-1)?.listings) break; // HTTP já resolve: não gastar créditos/tempo
  }

  const working = results.filter((x) => x.outcome.startsWith("ok"));
  const withData = working.filter((x) => (x.listings ?? 0) > 0);
  const verdict =
    !cfg.searchUrls.length ? (suggestions?.length ? "Configurar uma das páginas sugeridas como searchUrls" : working.length ? "Página inicial acessível; página de aluguel não encontrada automaticamente" : "Inacessível nos métodos testados")
    : withData.length ? `Coleta viável via ${withData.map((x) => x.method).join(", ")}`
    : working.length ? "Acessível, mas nenhum anúncio extraído — ajustar extrator/URL"
    : "Nenhum método obteve a página";
  return { source: cfg.key, url, robots, results, suggestions, verdict };
}

export function probeReportMarkdown(rows: ProbeRow[], when = new Date()): string {
  const lines = [`# Diagnóstico de fontes — ${when.toLocaleString("pt-BR")}`, ""];
  for (const r of rows) {
    lines.push(`## ${r.source}`, "", `URL testada: ${r.url}`, `robots.txt: ${r.robots}`, `**Resultado: ${r.verdict}**`, "");
    for (const x of r.results) lines.push(`- ${x.method}: ${x.outcome}${x.status ? ` (HTTP ${x.status})` : ""}${x.listings !== undefined ? ` — ${x.listings} anúncios extraídos` : ""}${x.ms ? ` — ${x.ms} ms` : ""}`);
    if (r.suggestions?.length) { lines.push("", "Páginas de aluguel encontradas:"); for (const s of r.suggestions) lines.push(`- ${s}`); }
    lines.push("");
  }
  return lines.join("\n");
}
