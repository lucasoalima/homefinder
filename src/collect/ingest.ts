import { and, eq, ne, notInArray } from "drizzle-orm";
import type { DB } from "@/db/client";
import { agencies, listingChanges, listings, photos, type Listing, type Source } from "@/db/schema";
import { compareListings } from "@/domain/dedupe";
import { normalizeRawListing } from "@/domain/normalize";
import type { RawInput } from "./connectors/types";

export interface IngestStats { created: number; updated: number; unchanged: number; invalid: number; removed: number; duplicates: number; possibleDuplicates: number }

const TRACKED: { field: keyof Listing; kind: "price" | "availability" | "policy" | "other" }[] = [
  { field: "priceMonthly", kind: "price" },
  { field: "availabilityStatus", kind: "availability" },
  { field: "availableFrom", kind: "availability" },
  { field: "petPolicy", kind: "policy" },
  { field: "furnished", kind: "other" },
];
const REMOVE_AFTER_MISSED_RUNS = 3;

function findOrCreateAgency(db: DB, name: string | null, phone: string | null): number | null {
  if (!name) return null;
  const existing = db.select().from(agencies).where(and(eq(agencies.name, name), eq(agencies.isSample, false))).get();
  if (existing) {
    if (phone && !existing.phone) db.update(agencies).set({ phone }).where(eq(agencies.id, existing.id)).run();
    return existing.id;
  }
  // E-mail NUNCA é preenchido aqui: só a partir de fonte oficial verificada (Etapa 4).
  return db.insert(agencies).values({ name, phone }).returning({ id: agencies.id }).get().id;
}

/** Galeria do anúncio. A página de BUSCA traz menos fotos (no Daft: 9 de 720×480) que o ANÚNCIO (15 de 1440×960):
 * uma lista menor nunca substitui uma maior — antes, cada nova busca encolhia a galeria completa. */
export function replacePhotos(db: DB, listingId: number, urls: string[], embedAllowed: boolean, pageUrl: string) {
  if (!urls.length) return;
  const current = db.select({ id: photos.id }).from(photos).where(eq(photos.listingId, listingId)).all().length;
  if (current > urls.length) return;
  db.delete(photos).where(eq(photos.listingId, listingId)).run();
  urls.forEach((url, position) =>
    db.insert(photos).values({ listingId, url, sourcePageUrl: pageUrl, embedAllowed, position }).run());
}

function findDuplicate(db: DB, candidate: Listing) {
  const others = db.select().from(listings)
    .where(and(ne(listings.sourceId, candidate.sourceId ?? -1), eq(listings.isSample, false)))
    .all()
    .filter((o) => o.id !== candidate.id && !o.duplicateOfId);
  let possible: Listing | null = null;
  for (const o of others) {
    const v = compareListings(candidate, o);
    if (v.verdict === "same") return { same: o, possible: null };
    if (v.verdict === "possible" && !possible) possible = o;
  }
  return { same: null, possible };
}

export const emptyStats = (): IngestStats => ({ created: 0, updated: 0, unchanged: 0, invalid: 0, removed: 0, duplicates: 0, possibleDuplicates: 0 });
export function addStats(a: IngestStats, b: IngestStats) {
  for (const k of Object.keys(a) as (keyof IngestStats)[]) a[k] += b[k];
  return a;
}

/** Grava o resultado de uma busca: cria, atualiza com histórico, detecta duplicatas e remoções. */
export function ingest(db: DB, source: Source, raws: RawInput[], opts: { complete: boolean; now?: string }): IngestStats {
  const now = opts.now ?? new Date().toISOString();
  const { stats, seen } = ingestBatch(db, source, raws, now);
  if (opts.complete) stats.removed += markMissing(db, source, seen, now);
  return stats;
}

/** Grava um lote (uma página de resultados ou um detalhe) sem mexer nos ausentes. */
export function ingestBatch(db: DB, source: Source, raws: RawInput[], now = new Date().toISOString()) {
  const stats = emptyStats();
  const seen: string[] = [];

  for (const input of raws) {
    // A página de busca não traz descrição: usa a já gravada (do detalhe) para não "esquecer" que é um quarto.
    let raw = input;
    if (!raw.description) {
      const prev = db.select({ description: listings.description }).from(listings).where(and(eq(listings.sourceId, source.id), eq(listings.externalId, raw.externalId))).get();
      if (prev?.description) raw = { ...raw, description: prev.description };
    }
    let n: ReturnType<typeof normalizeRawListing>;
    try { n = normalizeRawListing(raw); } catch { stats.invalid++; continue; }
    seen.push(n.externalId);
    const { photoUrls, agentName, agentPhone, ...fields } = n;
    const agencyId = findOrCreateAgency(db, agentName, agentPhone);
    const existing = db.select().from(listings).where(and(eq(listings.sourceId, source.id), eq(listings.externalId, n.externalId))).get();

    if (!existing) {
      const row = db.insert(listings).values({
        ...fields, sourceId: source.id, agencyId, city: "Dublin",
        ...(fields.lat !== null && fields.lng !== null ? { geoStatus: "verified" as const, geoSource: "source" } : {}),
        availabilityStatus: fields.availabilityStatus ?? "available", firstSeenAt: now, lastCheckedAt: now, updatedAt: now,
      }).returning().get();
      db.insert(listingChanges).values({ listingId: row.id, kind: "new", changedAt: now }).run();
      replacePhotos(db, row.id, photoUrls, source.allowPhotoEmbed, n.canonicalUrl);
      const dup = findDuplicate(db, row);
      if (dup.same) { db.update(listings).set({ duplicateOfId: dup.same.id }).where(eq(listings.id, row.id)).run(); stats.duplicates++; }
      else if (dup.possible) { db.update(listings).set({ possibleDuplicateOfId: dup.possible.id }).where(eq(listings.id, row.id)).run(); stats.possibleDuplicates++; }
      stats.created++;
      continue;
    }

    // Mescla: valor novo só substitui quando existe (busca traz menos campos que o detalhe).
    const merged: Partial<Listing> = {};
    for (const [k, v] of Object.entries(fields) as [keyof Listing, unknown][]) {
      if (v === null || v === undefined) continue;
      if (k === "petPolicy" && v === "not_stated" && existing.petPolicy !== "not_stated") continue;
      if (JSON.stringify(existing[k]) !== JSON.stringify(v)) (merged as Record<string, unknown>)[k] = v;
    }
    if (existing.availabilityStatus === "removed" && fields.availabilityStatus !== "removed") merged.availabilityStatus = "available";
    for (const t of TRACKED) {
      if (t.field in merged) {
        db.insert(listingChanges).values({
          listingId: existing.id, kind: t.kind, field: String(t.field),
          oldValue: existing[t.field] === null ? null : String(existing[t.field]),
          newValue: String(merged[t.field]), changedAt: now,
        }).run();
      }
    }
    db.update(listings).set({ ...merged, agencyId: existing.agencyId ?? agencyId, lastCheckedAt: now, missedRuns: 0, ...(Object.keys(merged).length ? { updatedAt: now } : {}) })
      .where(eq(listings.id, existing.id)).run();
    if (photoUrls.length) replacePhotos(db, existing.id, photoUrls, source.allowPhotoEmbed, n.canonicalUrl);
    if (Object.keys(merged).length) stats.updated++; else stats.unchanged++;
  }

  return { stats, seen };
}

/** Só chamado quando a busca leu todas as páginas — evita "remover" por falha parcial. */
export function markMissing(db: DB, source: Source, seen: string[], now: string): number {
  let removed = 0;
  {
    const missing = db.select().from(listings)
      .where(and(eq(listings.sourceId, source.id), ne(listings.availabilityStatus, "removed"), seen.length ? notInArray(listings.externalId, seen) : undefined))
      .all();
    for (const m of missing) {
      const missedRuns = m.missedRuns + 1;
      if (missedRuns >= REMOVE_AFTER_MISSED_RUNS) {
        db.update(listings).set({ missedRuns, availabilityStatus: "removed", updatedAt: now }).where(eq(listings.id, m.id)).run();
        db.insert(listingChanges).values({ listingId: m.id, kind: "removed", field: "availabilityStatus", oldValue: m.availabilityStatus, newValue: "removed", changedAt: now }).run();
        removed++;
      } else {
        db.update(listings).set({ missedRuns }).where(eq(listings.id, m.id)).run();
      }
    }
  }
  return removed;
}
