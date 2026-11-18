import "@/lib/load-env";
/**
 * Diagnóstico das FOTOS do Daft (não grava nada no banco):
 *   npm run probe:photo                 → usa a 1ª foto do Glandore Court (snapshot real em data/snapshots)
 *   npm run probe:photo -- <url-da-foto>
 * Testa: (1) HTTP direto da sua máquina e (2) Firecrawl (proxy basic), que é o método que já lê as páginas do Daft.
 * Mostra status, tipo de conteúdo e tamanho, e salva o que vier em data/photo-probe/ para conferência.
 * Custo: ~1 crédito Firecrawl.
 */
import fs from "node:fs";
import path from "node:path";
import { challengeVendor } from "./diagnose";
import { USER_AGENT } from "./fetchers/http";

const dir = path.resolve("data/photo-probe");
fs.mkdirSync(dir, { recursive: true });

function firstSnapshotPhoto(): string | null {
  const f = path.resolve("data/snapshots/daft-detail-6719769.html");
  if (!fs.existsSync(f)) return null;
  const m = fs.readFileSync(f, "utf8").match(/"size720x480":"(https:\/\/media\.daft\.ie\/[^"]+)"/);
  return m ? m[1].replace(/\\u002F/g, "/") : null;
}

async function main() {
  const url = process.argv[2] ?? firstSnapshotPhoto();
  if (!url) { console.log("Informe a URL de uma foto: npm run probe:photo -- <url>"); process.exitCode = 1; return; }
  console.log(`\n▶ Foto: ${url.slice(0, 90)}…\n`);

  // 1) HTTP direto
  try {
    const r = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" }, signal: AbortSignal.timeout(20_000) });
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = r.headers.get("content-type") ?? "?";
    const text = ct.includes("html") ? buf.toString("utf8") : "";
    console.log(`  http: HTTP ${r.status}, ${ct}, ${buf.length} bytes${r.headers.get("cf-mitigated") ? `, cf-mitigated: ${r.headers.get("cf-mitigated")}` : ""}${text && challengeVendor(text) ? ` — desafio ${challengeVendor(text)}` : ""}`);
    fs.writeFileSync(path.join(dir, `http.${ct.includes("image") ? "jpg" : "html"}`), buf);
  } catch (e) { console.log(`  http: erro de rede — ${e instanceof Error ? e.message : e}`); }

  // 2) Firecrawl (proxy basic), pedindo HTML bruto e uma captura de tela da foto renderizada
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) { console.log("  firecrawl: FIRECRAWL_API_KEY não definida"); return; }
  const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, formats: ["rawHtml", { type: "screenshot", fullPage: false }], proxy: "basic", maxAge: 0 }),
    signal: AbortSignal.timeout(90_000),
  });
  const body = await res.json().catch(() => ({})) as { success?: boolean; error?: string; data?: { rawHtml?: string; screenshot?: string; metadata?: Record<string, unknown> } };
  const md = body.data?.metadata ?? {};
  console.log(`  firecrawl: HTTP ${res.status}, success=${body.success}, status do site=${md.statusCode ?? "?"}, contentType=${md.contentType ?? "?"}, créditos=${md.creditsUsed ?? "?"}${body.error ? `, erro: ${body.error}` : ""}`);
  if (body.data?.rawHtml) {
    fs.writeFileSync(path.join(dir, "firecrawl-raw.html"), body.data.rawHtml);
    console.log(`     rawHtml: ${body.data.rawHtml.length} caracteres${challengeVendor(body.data.rawHtml) ? ` — desafio ${challengeVendor(body.data.rawHtml)}` : ""} (salvo em data/photo-probe/firecrawl-raw.html)`);
  }
  if (body.data?.screenshot) {
    const s = body.data.screenshot;
    if (s.startsWith("data:")) { fs.writeFileSync(path.join(dir, "firecrawl-screenshot.png"), Buffer.from(s.split(",")[1], "base64")); console.log("     screenshot: salvo em data/photo-probe/firecrawl-screenshot.png"); }
    else {
      const img = await fetch(s).then(async (r) => ({ ok: r.ok, ct: r.headers.get("content-type"), buf: Buffer.from(await r.arrayBuffer()) })).catch(() => null);
      if (img?.ok) { fs.writeFileSync(path.join(dir, "firecrawl-screenshot.png"), img.buf); console.log(`     screenshot: ${img.buf.length} bytes (${img.ct}) salvo em data/photo-probe/firecrawl-screenshot.png`); }
      else console.log(`     screenshot: URL devolvida, mas não baixou (${s.slice(0, 80)}…)`);
    }
  }
  // 3) Firecrawl com navegador (actions): abre a foto como página e lê os bytes por JavaScript (mesma origem
  //    da foto, então o navegador permite) + captura de tela como reserva.
  const script = `(async () => { const r = await fetch(location.href); const b = new Uint8Array(await r.arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return JSON.stringify({ status: r.status, type: r.headers.get("content-type"), b64: btoa(s) }); })()`;
  const res2 = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, formats: ["rawHtml"], proxy: "basic", maxAge: 0,
      actions: [{ type: "wait", milliseconds: 1000 }, { type: "executeJavascript", script }, { type: "screenshot" }] }),
    signal: AbortSignal.timeout(120_000),
  });
  const b2 = await res2.json().catch(() => ({})) as { success?: boolean; error?: string; data?: { metadata?: Record<string, unknown>; actions?: { screenshots?: string[]; javascriptReturns?: { type?: string; value?: unknown }[] } } };
  console.log(`  firecrawl+navegador: HTTP ${res2.status}, success=${b2.success}, status do site=${b2.data?.metadata?.statusCode ?? "?"}, créditos=${b2.data?.metadata?.creditsUsed ?? "?"}${b2.error ? `, erro: ${b2.error}` : ""}`);
  const trim = (o: unknown): unknown => typeof o === "string" ? (o.length > 300 ? `${o.slice(0, 300)}…(${o.length})` : o) : Array.isArray(o) ? o.map(trim) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, trim(v)])) : o;
  fs.writeFileSync(path.join(dir, "firecrawl-actions-response.json"), JSON.stringify(trim(b2), null, 2));
  const ret = b2.data?.actions?.javascriptReturns?.[0]?.value;
  if (ret) {
    try {
      const j = JSON.parse(typeof ret === "string" ? ret : JSON.stringify(ret)) as { status: number; type: string; b64: string };
      const buf = Buffer.from(j.b64, "base64");
      fs.writeFileSync(path.join(dir, "firecrawl-bytes.jpg"), buf);
      console.log(`     bytes da foto via JavaScript: HTTP ${j.status}, ${j.type}, ${buf.length} bytes (salvo em data/photo-probe/firecrawl-bytes.jpg)`);
    } catch (e) { console.log(`     javascriptReturns veio, mas não é o esperado: ${String(ret).slice(0, 120)}`); }
  } else console.log("     javascriptReturns: vazio");
  const shot = b2.data?.actions?.screenshots?.[0];
  if (shot) {
    const img = await fetch(shot).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null)).catch(() => null);
    if (img) { fs.writeFileSync(path.join(dir, "firecrawl-action-screenshot.png"), img); console.log(`     screenshot da ação: ${img.length} bytes (salvo em data/photo-probe/firecrawl-action-screenshot.png)`); }
  }

  // 4) Página do ANÚNCIO (HTML, sempre com navegador): a foto pode ser lida com CORS? + captura da página.
  const listingUrl = process.argv[3] ?? "https://www.daft.ie/for-rent/13-glandore-court-glandore-park-monkstown-co-dublin/6719769";
  const script2 = `(async () => { const u = ${JSON.stringify(url)}; try { const r = await fetch(u, { mode: "cors" }); const b = new Uint8Array(await r.arrayBuffer()); return JSON.stringify({ ok: true, status: r.status, type: r.headers.get("content-type"), bytes: b.length, acao: r.headers.get("access-control-allow-origin") }); } catch (e) { return JSON.stringify({ ok: false, error: String(e) }); } })()`;
  const res3 = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url: listingUrl, formats: [{ type: "screenshot", fullPage: false }], proxy: "basic", maxAge: 0,
      actions: [{ type: "wait", milliseconds: 2000 }, { type: "executeJavascript", script: script2 }] }),
    signal: AbortSignal.timeout(120_000),
  });
  const b3 = await res3.json().catch(() => ({})) as { success?: boolean; error?: string; data?: { screenshot?: string; metadata?: Record<string, unknown>; actions?: { javascriptReturns?: { value?: unknown }[] } } };
  fs.writeFileSync(path.join(dir, "firecrawl-listing-response.json"), JSON.stringify(trim(b3), null, 2));
  console.log(`  firecrawl+anúncio: HTTP ${res3.status}, success=${b3.success}, status do site=${b3.data?.metadata?.statusCode ?? "?"}, créditos=${b3.data?.metadata?.creditsUsed ?? "?"}${b3.error ? `, erro: ${b3.error}` : ""}`);
  console.log(`     leitura da foto com CORS dentro da página: ${JSON.stringify(b3.data?.actions?.javascriptReturns?.[0]?.value ?? "sem retorno")}`);
  if (b3.data?.screenshot) {
    const img = await fetch(b3.data.screenshot).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null)).catch(() => null);
    if (img) { fs.writeFileSync(path.join(dir, "firecrawl-listing-screenshot.png"), img); console.log(`     captura da página: ${img.length} bytes (data/photo-probe/firecrawl-listing-screenshot.png)`); }
  }

  console.log("\nResultado salvo em data/photo-probe/. Mande a saída acima.\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
