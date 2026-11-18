import { beforeEach, describe, expect, it } from "vitest";
import { createDb, runMigrations, type DB } from "@/db/client";
import { seed } from "@/db/seed";
import { applyFilters, parseFilters } from "@/domain/filters";
import { acknowledgeNew, countNewSinceAck, getListingDetail, listAllListings, setUserStatus } from "@/lib/repo";

let db: DB;
beforeEach(() => {
  db = createDb(":memory:");
  runMigrations(db);
  seed(db);
});

describe("repositório + seed (SQLite em memória)", () => {
  it("seed é idempotente e marca tudo como exemplo", () => {
    seed(db);
    const all = listAllListings(db);
    expect(all).toHaveLength(9);
    expect(all.every((l) => l.isSample && l.title.startsWith("[Exemplo]"))).toBe(true);
  });
  it("lista principal só mostra elegíveis", () => {
    const { matches } = applyFilters(listAllListings(db), parseFilters({}));
    const titles = matches.map((m) => m.listing.title).join("|");
    expect(titles).not.toMatch(/Blackrock|Sallynoggin|Cherrywood|Monkstown/); // pets proibidos, share, €2.200, fiador
    expect(matches.length).toBe(5);
  });
  it("favoritar e descartar persistem", () => {
    const [first] = listAllListings(db);
    expect(setUserStatus(db, first.id, "favorite")).toBe(true);
    expect(getListingDetail(db, first.id)?.listing.userStatus).toBe("favorite");
    setUserStatus(db, first.id, "discarded");
    const { matches } = applyFilters(listAllListings(db), parseFilters({}));
    expect(matches.find((m) => m.listing.id === first.id)).toBeUndefined();
    expect(setUserStatus(db, 99999, "favorite")).toBe(false);
  });
  it("contador de novos zera após reconhecer", () => {
    expect(countNewSinceAck(db)).toBeGreaterThan(0);
    acknowledgeNew(db);
    expect(countNewSinceAck(db)).toBe(0);
  });
});
