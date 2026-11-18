import "@/lib/load-env";
/**
 * Diagnóstico: o navegador do Firecrawl abre o ANÚNCIO do Daft (como um visitante normal; as fotos aparecem
 * na página — ver data/photo-probe/firecrawl-listing-screenshot.png) e tira uma captura de cada foto,
 * mostrando-a sozinha na tela. Testa 3 fotos do Glandore Court. Não grava nada no banco.
 *   npm run probe:gallery
 */
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("data/photo-probe");
fs.mkdirSync(dir, { recursive: true });
const LISTING = "https://www.daft.ie/for-rent/13-glandore-court-glandore-park-monkstown-co-dublin/6719769";

function snapshotPhotos(n: number): string[] {
  const html = fs.readFileSync(path.resolve("data/snapshots/daft-detail-6719769.html"), "utf8");
  const data = JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)![1]);
  const imgs = data.props.pageProps.listing.media.images as Record<string, string>[];
  return imgs.slice(0, n).map((i) => i.size1440x960 ?? i.size720x480);
}

/** Mostra uma foto sozinha, ocupando a tela, e espera ela carregar. */
const showPhoto = (u: string) => `(async () => {
  document.documentElement.innerHTML = '<body style="margin:0;background:#000"><img id="hf" style="display:block;width:100vw;height:100vh;object-fit:contain"></body>';
  const img = document.getElementById("hf");
  const r = await new Promise((res) => { img.onload = () => res("ok " + img.naturalWidth + "x" + img.naturalHeight); img.onerror = () => res("erro"); img.src = ${JSON.stringify(u)}; setTimeout(() => res("timeout"), 15000); });
  return r;
})()`;

async function main() {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) { console.log("FIRECRAWL_API_KEY não definida"); return; }
  const photos = snapshotPhotos(3);
  const actions: unknown[] = [{ type: "wait", milliseconds: 2000 }];
  for (const u of photos) actions.push({ type: "executeJavascript", script: showPhoto(u) }, { type: "wait", milliseconds: 500 }, { type: "screenshot", viewport: { width: 1440, height: 960 } });
  const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url: LISTING, formats: ["rawHtml"], proxy: "basic", maxAge: 0, actions }),
    signal: AbortSignal.timeout(180_000),
  });
  const b = await res.json().catch(() => ({})) as { success?: boolean; error?: string; data?: { warning?: string; metadata?: Record<string, unknown>; actions?: { screenshots?: string[]; javascriptReturns?: { value?: unknown }[] } } };
  console.log(`\nfirecrawl: HTTP ${res.status}, success=${b.success}, status do site=${b.data?.metadata?.statusCode ?? "?"}, créditos=${b.data?.metadata?.creditsUsed ?? "?"}${b.error ? `, erro: ${b.error}` : ""}${b.data?.warning ? `\n  aviso: ${b.data.warning}` : ""}`);
  console.log(`carregamento das fotos na página: ${JSON.stringify((b.data?.actions?.javascriptReturns ?? []).map((r) => r.value))}`);
  const shots = b.data?.actions?.screenshots ?? [];
  for (const [i, s] of shots.entries()) {
    const img = await fetch(s).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null)).catch(() => null);
    if (img) { const f = `gallery-${i + 1}.png`; fs.writeFileSync(path.join(dir, f), img); console.log(`  foto ${i + 1}: ${img.length} bytes → data/photo-probe/${f}`); }
  }
  if (!shots.length) console.log("  nenhuma captura devolvida");
  console.log("");
}
main().catch((e) => { console.error(e); process.exit(1); });
