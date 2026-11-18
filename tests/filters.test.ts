import { describe, expect, it } from "vitest";
import type { Listing } from "@/db/schema";
import { applyFilters, filtersToQuery, parseFilters } from "@/domain/filters";

let id = 0;
function mk(p: Partial<Listing>): Listing {
  id++;
  return {
    id, isSample: true, sourceId: 1, agencyId: null, externalId: `x${id}`, canonicalUrl: null, title: `L${id}`,
    developmentName: null, unit: null, addressLine: null, neighbourhood: "Glasthule", city: "Dublin", eircode: null,
    lat: null, lng: null, geoStatus: "unverified", commuteMinutes: null, commuteProvider: null, propertyType: "apartment",
    sharedFacilities: false, bedrooms: 1, bathrooms: 1, areaSqm: null, priceMonthly: 1800, currency: "EUR", priceRaw: null,
    deposit: null, furnished: null, availableFrom: null, availabilityStatus: "available", petPolicy: "not_stated",
    petEvidence: null, financialRequirements: null, description: null, publishedAt: null,
    firstSeenAt: `2026-11-${String(10 + id).padStart(2, "0")}T00:00:00.000Z`, lastCheckedAt: "2026-11-14T00:00:00.000Z",
    duplicateOfId: null, possibleDuplicateOfId: null, missedRuns: 0, commuteSummary: null, commuteCheckedAt: null,
    geoSource: null, nearestRailName: null, nearestRailMeters: null, busStopsWithin400m: null,
    userStatus: "none", contactStatus: "not_contacted", createdAt: "", updatedAt: "", ...p,
  };
}

describe("parseFilters", () => {
  it("aplica padrões do briefing", () => {
    const f = parseFilters({});
    expect(f.maxPrice).toBe(2200);
    expect(f.pets).not.toContain("prohibited");
    expect(f.types).toEqual(["apartment", "studio", "house", "flat"]);
  });
  it("descarta valores inválidos sem quebrar", () => {
    const f = parseFilters({ maxPrice: "abc", pets: "foo,two_cats_allowed", sort: "hack" });
    expect(f.maxPrice).toBe(2200);
    expect(f.pets).toEqual(["two_cats_allowed"]);
    expect(f.sort).toBe("best_match");
  });
  it("round-trip para query string", () => {
    expect(filtersToQuery({ maxPrice: 1800, area: "Bray" })).toBe("?maxPrice=1800&area=Bray");
    expect(filtersToQuery(parseFilters({}))).toBe("");
  });
});

describe("applyFilters", () => {
  const data = [
    mk({ priceMonthly: 1500, petPolicy: "two_cats_allowed" }),
    mk({ priceMonthly: 2100, neighbourhood: "Bray" }),
    mk({ priceMonthly: 2200 }),
    mk({ petPolicy: "prohibited" }),
    mk({ propertyType: "house_share", sharedFacilities: true }),
    mk({ userStatus: "discarded" }),
    mk({ userStatus: "favorite", commuteMinutes: 45 }),
    mk({ priceMonthly: null, title: "Sea view in Dalkey" }),
  ];

  it("lista só elegíveis por padrão", () => {
    const { matches, excluded } = applyFilters(data, parseFilters({}));
    expect(matches.map((m) => m.listing.id).sort()).toEqual([1, 2, 7, 8].sort());
    expect(excluded).toHaveLength(0);
  });
  it("mostra excluídos com motivo quando pedido", () => {
    const { excluded } = applyFilters(data, parseFilters({ showExcluded: "1" }));
    expect(excluded.map((e) => e.listing.id).sort()).toEqual([3, 4, 5]);
    expect(excluded.every((e) => e.eligibility.reasons.length > 0)).toBe(true);
  });
  it("filtra por pets, área, texto, favoritos e descartados", () => {
    expect(applyFilters(data, parseFilters({ pets: "two_cats_allowed" })).matches.map((m) => m.listing.id)).toEqual([1]);
    expect(applyFilters(data, parseFilters({ area: "bray" })).matches.map((m) => m.listing.id)).toEqual([2]);
    expect(applyFilters(data, parseFilters({ q: "dalkey" })).matches.map((m) => m.listing.id)).toEqual([8]);
    expect(applyFilters(data, parseFilters({ view: "favorites" })).matches.map((m) => m.listing.id)).toEqual([7]);
    expect(applyFilters(data, parseFilters({ view: "discarded" })).matches.map((m) => m.listing.id)).toEqual([6]);
  });
  it("deslocamento: exclui só rotas verificadas acima do limite; mantém não verificadas", () => {
    const ids = applyFilters(data, parseFilters({ maxCommute: "30" })).matches.map((m) => m.listing.id);
    expect(ids).not.toContain(7);
    expect(ids).toContain(1);
  });
  it("ordena por preço com preço desconhecido no fim", () => {
    const ids = applyFilters(data, parseFilters({ sort: "price_asc" })).matches.map((m) => m.listing.id);
    expect(ids[0]).toBe(1);
    expect(ids.at(-1)).toBe(8);
  });
});
