import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Cópias locais das fotos (uso pessoal), para fontes cujo servidor de imagens só entrega a foto dentro do
 * próprio site. Caso real: media.daft.ie responde 403/503 (desafio Cloudflare) a fotos exibidas fora do daft.ie,
 * mas as fotos aparecem normalmente na página do anúncio — de onde são capturadas (ver capture.ts).
 */
export const photoDir = () => path.resolve(process.env.PHOTO_DIR ?? "data/photos");

const sha = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 24);

/**
 * Chave estável da foto. No Daft a URL é um JSON em base64 com o ARQUIVO ("key") e o tamanho pedido; a busca usa
 * 720×480 e o anúncio 1440×960 da mesma foto (visto nos snapshots reais) — a chave é o arquivo, então os dois
 * tamanhos apontam para a mesma cópia local.
 */
export function photoKey(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === "media.daft.ie") {
      const j = JSON.parse(Buffer.from(u.pathname.slice(1), "base64").toString("utf8")) as { key?: string };
      if (j.key) return sha(`daft:${j.key}`);
      return sha(u.origin + u.pathname);
    }
  } catch { /* usa a URL inteira */ }
  return sha(url);
}

/** Chave usada na primeira versão (caminho completo); mantida só para achar cópias já guardadas. */
function legacyKey(url: string): string | null {
  try { const u = new URL(url); return u.hostname === "media.daft.ie" ? sha(u.origin + u.pathname) : null; } catch { return null; }
}

export const KEY_RE = /^[a-f0-9]{24}$/;
const fileFor = (key: string) => path.join(photoDir(), `${key}.img`);

function cachedKey(url: string): string | null {
  const k = photoKey(url);
  if (fs.existsSync(fileFor(k))) return k;
  const old = legacyKey(url);
  return old && fs.existsSync(fileFor(old)) ? old : null;
}

export function isCached(url: string) { return cachedKey(url) !== null; }

/** URL para exibir: a cópia local quando existe; senão a original. */
export function displayUrl(url: string) { const k = cachedKey(url); return k ? `/api/photos/${k}` : url; }

export function savePhoto(url: string, data: Buffer) {
  fs.mkdirSync(photoDir(), { recursive: true });
  fs.writeFileSync(fileFor(photoKey(url)), data);
}

export function readPhoto(key: string): { data: Buffer; type: string } | null {
  if (!KEY_RE.test(key)) return null;
  const f = fileFor(key);
  if (!fs.existsSync(f)) return null;
  const data = fs.readFileSync(f);
  const type = data[0] === 0xff && data[1] === 0xd8 ? "image/jpeg" : data[0] === 0x89 && data[1] === 0x50 ? "image/png" : data.subarray(8, 12).toString() === "WEBP" ? "image/webp" : "application/octet-stream";
  return { data, type };
}
