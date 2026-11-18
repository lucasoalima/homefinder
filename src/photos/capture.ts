import { log } from "@/lib/log";

/**
 * Captura das fotos pelo navegador do Firecrawl (proxy basic — o mesmo método que já lê as páginas do Daft):
 * abre a página do anúncio como um visitante normal, mostra cada foto sozinha na tela e tira uma captura.
 * Validado em 14/11/2026 (npm run probe:gallery): 3 fotos 1440×960 do anúncio 6719769 em 1 chamada = 1 crédito.
 * Não contorna verificação nenhuma: se a página do anúncio não abrir, nada é capturado.
 */
export interface CaptureResult { saved: number; failed: number; credits: number; errors: string[] }

export const showPhotoScript = (u: string) => `(async () => {
  document.documentElement.innerHTML = '<body style="margin:0;background:#000"><img id="hf" style="display:block;width:100vw;height:100vh;object-fit:contain"></body>';
  const img = document.getElementById("hf");
  return await new Promise((res) => { img.onload = () => res("ok " + img.naturalWidth + "x" + img.naturalHeight); img.onerror = () => res("erro"); img.src = ${JSON.stringify(u)}; setTimeout(() => res("timeout"), 15000); });
})()`;

export function buildActions(photoUrls: string[], viewport = { width: 1440, height: 960 }) {
  const actions: unknown[] = [{ type: "wait", milliseconds: 2000 }];
  for (const u of photoUrls) actions.push({ type: "executeJavascript", script: showPhotoScript(u) }, { type: "wait", milliseconds: 400 }, { type: "screenshot", viewport });
  return actions;
}

async function toJpeg(png: Buffer): Promise<Buffer> {
  try {
    const sharp = (await import("sharp")).default;
    return await sharp(png).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
  } catch { return png; } // sem sharp: guarda o PNG (o servidor detecta o tipo pelo conteúdo)
}

export async function capturePhotos(
  pageUrl: string,
  photoUrls: string[],
  save: (photoUrl: string, data: Buffer) => void,
  opts: { apiKey: string; perCall?: number; fetchImpl?: typeof fetch; canSpend?: (n: number) => boolean; baseUrl?: string },
): Promise<CaptureResult> {
  const f = opts.fetchImpl ?? fetch;
  const per = opts.perCall ?? 12;
  const out: CaptureResult = { saved: 0, failed: 0, credits: 0, errors: [] };
  for (let i = 0; i < photoUrls.length; i += per) {
    const chunk = photoUrls.slice(i, i + per);
    if (opts.canSpend && !opts.canSpend(1)) { out.errors.push("orçamento de créditos de fotos atingido"); out.failed += photoUrls.length - i; break; }
    try {
      const res = await f(`${opts.baseUrl ?? "https://api.firecrawl.dev"}/v2/scrape`, {
        method: "POST",
        headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ url: pageUrl, formats: ["rawHtml"], proxy: "basic", maxAge: 0, actions: buildActions(chunk) }),
        signal: AbortSignal.timeout(240_000),
      });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; data?: { metadata?: { statusCode?: number; creditsUsed?: number }; actions?: { screenshots?: string[]; javascriptReturns?: { value?: unknown }[] } } };
      out.credits += body.data?.metadata?.creditsUsed ?? 1;
      if (!res.ok || !body.success) { out.failed += chunk.length; out.errors.push(`Firecrawl HTTP ${res.status}: ${body.error ?? "sem detalhe"}`); continue; }
      if ((body.data?.metadata?.statusCode ?? 200) >= 400) { out.failed += chunk.length; out.errors.push(`página do anúncio respondeu HTTP ${body.data?.metadata?.statusCode}`); continue; }
      const loaded = (body.data?.actions?.javascriptReturns ?? []).map((r) => String(r.value ?? ""));
      const shots = body.data?.actions?.screenshots ?? [];
      for (const [j, u] of chunk.entries()) {
        if (!loaded[j]?.startsWith("ok") || !shots[j]) { out.failed++; out.errors.push(`foto ${i + j + 1}: ${loaded[j] || "sem captura"}`); continue; }
        const img = await f(shots[j]).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null)).catch(() => null);
        if (!img) { out.failed++; out.errors.push(`foto ${i + j + 1}: captura não baixou`); continue; }
        save(u, await toJpeg(img));
        out.saved++;
      }
    } catch (e) {
      out.failed += chunk.length;
      out.errors.push(String(e instanceof Error ? e.message : e));
    }
  }
  if (out.errors.length) log("warn", "photo capture issues", { pageUrl, errors: out.errors.slice(0, 5) });
  return out;
}

/**
 * Daft: a lista de fotos vem da PRÓPRIA página do anúncio (__NEXT_DATA__, galeria completa em 1440×960) —
 * não depende das URLs gravadas no banco (a busca guarda só 9 fotos menores por card).
 * Ações: lê a lista → para cada índice, mostra a foto sozinha → captura.
 */
export const COLLECT_DAFT_GALLERY = `(() => {
  const d = window.__NEXT_DATA__ || JSON.parse(document.getElementById("__NEXT_DATA__").textContent);
  const imgs = (((d.props || {}).pageProps || {}).listing || {}).media ? d.props.pageProps.listing.media.images || [] : [];
  window.__hfImgs = imgs.map((i) => i.size1440x960 || i.size1200x1200 || i.size720x480 || Object.values(i).find((v) => typeof v === "string" && v.startsWith("https://media.daft.ie/"))).filter(Boolean);
  return JSON.stringify(window.__hfImgs);
})()`;

export const showGalleryIndexScript = (k: number) => `(async () => {
  const u = (window.__hfImgs || [])[${k}];
  if (!u) return "none";
  document.documentElement.innerHTML = '<body style="margin:0;background:#000"><img id="hf" style="display:block;width:100vw;height:100vh;object-fit:contain"></body>';
  const img = document.getElementById("hf");
  const r = await new Promise((res) => { img.onload = () => res("ok " + img.naturalWidth + "x" + img.naturalHeight); img.onerror = () => res("erro"); img.src = u; setTimeout(() => res("timeout"), 15000); });
  return r + "|" + u;
})()`;

export interface GalleryResult extends CaptureResult { gallery: string[] }

export async function captureDaftGallery(
  pageUrl: string,
  save: (photoUrl: string, data: Buffer) => void,
  opts: { apiKey: string; max?: number; perCall?: number; skip?: (photoUrl: string) => boolean; fetchImpl?: typeof fetch; canSpend?: (n: number) => boolean; baseUrl?: string },
): Promise<GalleryResult> {
  const f = opts.fetchImpl ?? fetch;
  const per = opts.perCall ?? 12;
  const max = opts.max ?? 25;
  const out: GalleryResult = { saved: 0, failed: 0, credits: 0, errors: [], gallery: [] };
  for (let start = 0; start < max; start += per) {
    if (out.gallery.length && start >= out.gallery.length) break;
    if (opts.canSpend && !opts.canSpend(1)) { out.errors.push("orçamento de créditos de fotos atingido"); break; }
    const idx = Array.from({ length: Math.min(per, max - start) }, (_, i) => start + i)
      .filter((k) => !out.gallery.length || (k < out.gallery.length && !opts.skip?.(out.gallery[k])));
    if (!idx.length) continue;
    const actions: unknown[] = [{ type: "wait", milliseconds: 2000 }, { type: "executeJavascript", script: COLLECT_DAFT_GALLERY }];
    for (const k of idx) actions.push({ type: "executeJavascript", script: showGalleryIndexScript(k) }, { type: "wait", milliseconds: 400 }, { type: "screenshot", viewport: { width: 1440, height: 960 } });
    try {
      const res = await f(`${opts.baseUrl ?? "https://api.firecrawl.dev"}/v2/scrape`, {
        method: "POST",
        headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ url: pageUrl, formats: ["rawHtml"], proxy: "basic", maxAge: 0, actions }),
        signal: AbortSignal.timeout(240_000),
      });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; data?: { metadata?: { statusCode?: number; creditsUsed?: number }; actions?: { screenshots?: string[]; javascriptReturns?: { value?: unknown }[] } } };
      out.credits += body.data?.metadata?.creditsUsed ?? 1;
      if (!res.ok || !body.success) { out.errors.push(`Firecrawl HTTP ${res.status}: ${body.error ?? "sem detalhe"}`); break; }
      if ((body.data?.metadata?.statusCode ?? 200) >= 400) { out.errors.push(`página do anúncio respondeu HTTP ${body.data?.metadata?.statusCode}`); break; }
      const rets = (body.data?.actions?.javascriptReturns ?? []).map((r) => String(r.value ?? ""));
      if (!out.gallery.length) { try { out.gallery = JSON.parse(rets[0] || "[]"); } catch { out.gallery = []; } }
      if (!out.gallery.length) { out.errors.push("galeria não encontrada na página do anúncio"); break; }
      const shots = body.data?.actions?.screenshots ?? [];
      for (const [j, k] of idx.entries()) {
        const r = rets[j + 1] ?? "";
        const [status, url] = r.split("|");
        if (status === "none") continue;
        if (!status?.startsWith("ok") || !url || !shots[j]) { out.failed++; out.errors.push(`foto ${k + 1}: ${status || "sem captura"}`); continue; }
        const img = await f(shots[j]).then(async (x) => (x.ok ? Buffer.from(await x.arrayBuffer()) : null)).catch(() => null);
        if (!img) { out.failed++; out.errors.push(`foto ${k + 1}: captura não baixou`); continue; }
        save(url, await toJpeg(img));
        out.saved++;
      }
    } catch (e) {
      out.errors.push(String(e instanceof Error ? e.message : e));
      break;
    }
  }
  if (out.errors.length) log("warn", "daft gallery capture issues", { pageUrl, errors: out.errors.slice(0, 5) });
  return out;
}
