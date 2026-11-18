import { displayUrl } from "@/photos/store";
import { and, asc, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import type { DB } from "@/db/client";
import { agencies, appState, contactEvents, listingChanges, listings, photos, sources } from "@/db/schema";

export function listAllListings(db: DB) {
  return db.select().from(listings).all();
}

export function getListingDetail(db: DB, id: number) {
  const listing = db.select().from(listings).where(eq(listings.id, id)).get();
  if (!listing) return null;
  return {
    listing,
    photos: db.select().from(photos).where(eq(photos.listingId, id)).orderBy(asc(photos.position)).all(),
    agency: listing.agencyId ? db.select().from(agencies).where(eq(agencies.id, listing.agencyId)).get() ?? null : null,
    source: listing.sourceId ? db.select().from(sources).where(eq(sources.id, listing.sourceId)).get() ?? null : null,
    changes: db.select().from(listingChanges).where(eq(listingChanges.listingId, id)).orderBy(desc(listingChanges.changedAt)).all(),
    contacts: db.select().from(contactEvents).where(eq(contactEvents.listingId, id)).orderBy(desc(contactEvents.createdAt)).all(),
  };
}

export function setUserStatus(db: DB, id: number, status: "none" | "favorite" | "discarded") {
  const res = db
    .update(listings)
    .set({ userStatus: status, updatedAt: new Date().toISOString() })
    .where(eq(listings.id, id))
    .run();
  return res.changes === 1;
}

export function listNeighbourhoods(db: DB): string[] {
  return db
    .selectDistinct({ n: listings.neighbourhood })
    .from(listings)
    .where(isNotNull(listings.neighbourhood))
    .orderBy(asc(listings.neighbourhood))
    .all()
    .map((r) => r.n!)
}

const ACK_KEY = "new_listings_acknowledged_at";

export function countNewSinceAck(db: DB): number {
  const ack = db.select().from(appState).where(eq(appState.key, ACK_KEY)).get()?.value ?? "1970-01-01T00:00:00.000Z";
  return (
    db
      .select({ c: sql<number>`count(*)` })
      .from(listings)
      .where(and(gt(listings.firstSeenAt, ack), sql`${listings.userStatus} != 'discarded'`))
      .get()?.c ?? 0
  );
}

export function acknowledgeNew(db: DB, at = new Date().toISOString()) {
  db.insert(appState).values({ key: ACK_KEY, value: at }).onConflictDoUpdate({ target: appState.key, set: { value: at } }).run();
}

export function listSources(db: DB) {
  return db.select().from(sources).orderBy(asc(sources.kind), asc(sources.name)).all();
}

export function photosByListing(db: DB) {
  const map = new Map<number, (typeof photos.$inferSelect)[]>();
  for (const p of db.select().from(photos).orderBy(asc(photos.position)).all()) {
    const arr = map.get(p.listingId) ?? [];
    arr.push({ ...p, url: displayUrl(p.url) });
    map.set(p.listingId, arr);
  }
  return map;
}
