import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { DB } from "@/db/client";
import { listings, photos, sources } from "@/db/schema";
import { evaluateEligibility } from "@/domain/eligibility";
import { log } from "@/lib/log";
import { captureDaftGallery, capturePhotos } from "./capture";
import { replacePhotos } from "@/collect/ingest";
import { isCached, savePhoto } from "./store";

/** Fontes cujas fotos só aparecem dentro do próprio site e por isso são guardadas localmente. */
export const PHOTO_CACHE_SOURCES = ["daft"];

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export interface PhotoCacheReport { listings: number; saved: number; failed: number; credits: number; skippedNoKey?: boolean }

/** Página do anúncio que o navegador abre (o Daft redireciona daft.ie → www.daft.ie; usamos o endereço final). */
const pageUrlFor = (u: string) => u.replace(/^https:\/\/daft\.ie\//, "https://www.daft.ie/");

/** Guarda as fotos ainda não guardadas dos anúncios indicados. Cada anúncio custa ~1 crédito a cada 12 fotos. */
export async function cachePhotosFor(db: DB, listingIds: number[], opts: { fetchImpl?: typeof fetch; creditLimit?: number; maxPerListing?: number; forceGallery?: boolean; onProgress?: (msg: string) => void } = {}): Promise<PhotoCacheReport> {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  const rep: PhotoCacheReport = { listings: 0, saved: 0, failed: 0, credits: 0 };
  if (!apiKey) return { ...rep, skippedNoKey: true };
  const limit = opts.creditLimit ?? num(process.env.PHOTO_CACHE_CREDIT_LIMIT, 80);
  const maxPer = opts.maxPerListing ?? num(process.env.PHOTO_CACHE_MAX_PER_LISTING, 25);
  for (const [n, id] of listingIds.entries()) {
    if (rep.credits >= limit) { opts.onProgress?.(`Limite de ${limit} créditos atingido — o restante fica para a próxima vez.`); break; }
    const l = db.select({ id: listings.id, url: listings.canonicalUrl, sourceId: listings.sourceId }).from(listings).where(eq(listings.id, id)).get();
    if (!l?.url) continue;
    const src = l.sourceId ? db.select().from(sources).where(eq(sources.id, l.sourceId)).get() : undefined;
    if (src?.key === "daft") {
      // Galeria completa lida da página do anúncio; fotos já guardadas são puladas.
      const stored = db.select({ url: photos.url }).from(photos).where(eq(photos.listingId, id)).all().map((p) => p.url);
      // Galeria completa (mais que as 9 fotos da busca) e tudo guardado: nada a fazer.
      if (!opts.forceGallery && stored.length > 9 && stored.every(isCached)) continue;
      opts.onProgress?.(`[${n + 1}/${listingIds.length}] imóvel #${id}: capturando a galeria (pode levar 1–2 min)…`);
      const r = await captureDaftGallery(pageUrlFor(l.url), savePhoto, { apiKey, max: maxPer, skip: isCached, fetchImpl: opts.fetchImpl, canSpend: (c) => rep.credits + c <= limit });
      opts.onProgress?.(`      ${r.saved} fotos guardadas${r.failed ? `, ${r.failed} falharam` : ""} · ${r.credits} crédito(s)${r.errors.length && !r.saved ? ` · ${r.errors[0]}` : ""}`);
      if (r.gallery.length) replacePhotos(db, id, r.gallery.slice(0, maxPer), src.allowPhotoEmbed, l.url);
      rep.listings++; rep.saved += r.saved; rep.failed += r.failed; rep.credits += r.credits;
      continue;
    }
    const todo = db.select({ url: photos.url }).from(photos).where(eq(photos.listingId, id)).orderBy(asc(photos.position)).all()
      .map((p) => p.url).slice(0, maxPer).filter((u) => !isCached(u));
    if (!todo.length) continue;
    const r = await capturePhotos(pageUrlFor(l.url), todo, savePhoto, { apiKey, fetchImpl: opts.fetchImpl, canSpend: (n) => rep.credits + n <= limit });
    rep.listings++; rep.saved += r.saved; rep.failed += r.failed; rep.credits += r.credits;
  }
  log("info", "photo cache", { ...rep });
  return rep;
}

/** Depois da busca: guarda as fotos dos anúncios que passam nos critérios (os primeiros a aparecer na lista). */
export async function cacheEligiblePhotos(db: DB, opts: { fetchImpl?: typeof fetch; creditLimit?: number; onProgress?: (msg: string) => void } = {}) {
  const srcIds = db.select({ id: sources.id }).from(sources).where(and(inArray(sources.key, PHOTO_CACHE_SOURCES), eq(sources.allowPhotoEmbed, true))).all().map((s) => s.id);
  if (!srcIds.length) return { listings: 0, saved: 0, failed: 0, credits: 0 };
  const rows = db.select().from(listings).where(and(inArray(listings.sourceId, srcIds), eq(listings.isSample, false), isNull(listings.duplicateOfId))).all()
    .filter((l) => evaluateEligibility(l).eligible)
    .sort((a, b) => (a.priceMonthly ?? 9e9) - (b.priceMonthly ?? 9e9));
  return cachePhotosFor(db, rows.map((l) => l.id), opts);
}
