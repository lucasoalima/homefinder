import { describe, expect, it } from "vitest";
import type { Listing } from "@/db/schema";
import { DEFAULT_WEIGHTS, parseAvailableFrom, scoreListing, WeightsSchema } from "@/domain/ranking";
import { emptyFinancialRequirements } from "@/domain/types";

const NOW = new Date("2026-11-14T00:00:00Z");
function mk(p: Partial<Listing> = {}): Listing {
  return {
    id: 1, isSample: false, sourceId: 1, agencyId: 1, externalId: "1", canonicalUrl: null, title: "x", developmentName: null, unit: null, addressLine: null,
    neighbourhood: null, city: null, eircode: null, lat: null, lng: null, geoStatus: "unverified", commuteMinutes: null, commuteProvider: null, commuteSummary: null,
    commuteCheckedAt: null, geoSource: null, nearestRailName: null, nearestRailMeters: null, busStopsWithin400m: null, propertyType: "apartment", sharedFacilities: false,
    bedrooms: 1, bathrooms: 1, areaSqm: null, priceMonthly: null, currency: "EUR", priceRaw: null, deposit: null, furnished: null, availableFrom: null,
    availabilityStatus: "available", petPolicy: "not_stated", petEvidence: null, financialRequirements: null, description: null, publishedAt: null, firstSeenAt: "",
    lastCheckedAt: "", duplicateOfId: null, possibleDuplicateOfId: null, missedRuns: 0, userStatus: "none", contactStatus: "not_contacted", createdAt: "", updatedAt: "", ...p,
  };
}

describe("parseAvailableFrom", () => {
  it.each([
    ["20th February 2027", "2027-02-20"], ["1 Mar", "2027-03-01"], ["2027-02-22", "2027-02-22"], ["February", "2027-02-01"],
    // formato real do quadro "Available From" do Daft (anúncio Boghall Road, Bray, coletado em 14/11/2026)
    ["Dec 15th, 2026", "2026-12-15"], ["Feb 1st, 2027", "2027-02-01"], ["Mar 3rd", "2027-03-03"],
  ])("%s", (t, iso) => expect((parseAvailableFrom(t, NOW) as Date).toISOString().slice(0, 10)).toBe(iso));
  it("imediato e desconhecido", () => {
    expect(parseAvailableFrom("Available immediately", NOW)).toBe("now");
    expect(parseAvailableFrom("ask agent", NOW)).toBeNull();
  });
});

describe("scoreListing", () => {
  it("sem nenhuma informação fica neutro (50), nunca reprovado", () => {
    const s = scoreListing(mk({ propertyType: "unknown", bedrooms: null }), null, DEFAULT_WEIGHTS, 2200, NOW);
    expect(s.total).toBe(50);
    expect(s.known).toBe(0);
  });
  it("imóvel ideal pontua alto e explica cada critério", () => {
    const fin = emptyFinancialRequirements();
    fin.requiresIrishEmployment = { status: "confirmed", value: false, evidence: "x" };
    fin.requiresGuarantor = { status: "confirmed", value: false, evidence: "x" };
    fin.acceptsBankStatements = { status: "confirmed", value: true, evidence: "x" };
    const s = scoreListing(mk({ priceMonthly: 1500, commuteMinutes: 12, petPolicy: "two_cats_allowed", availableFrom: "20 February 2027", financialRequirements: fin }), 8, DEFAULT_WEIGHTS, 2200, NOW);
    expect(s.total).toBeGreaterThan(85);
    expect(s.known).toBe(7);
    expect(s.parts.find((p) => p.criterion === "availability")?.reason).toContain("2 dias antes");
  });
  it("pesos mudam a ordem", () => {
    const cheapFar = mk({ priceMonthly: 1300, commuteMinutes: 44 });
    const pricyNear = mk({ priceMonthly: 2100, commuteMinutes: 10 });
    const priceFirst = { ...DEFAULT_WEIGHTS, price: 10, commute: 1 };
    const commuteFirst = { ...DEFAULT_WEIGHTS, price: 1, commute: 10 };
    expect(scoreListing(cheapFar, null, priceFirst, 2200, NOW).total).toBeGreaterThan(scoreListing(pricyNear, null, priceFirst, 2200, NOW).total);
    expect(scoreListing(pricyNear, null, commuteFirst, 2200, NOW).total).toBeGreaterThan(scoreListing(cheapFar, null, commuteFirst, 2200, NOW).total);
  });
  it("peso zero remove o critério da conta", () => {
    const s = scoreListing(mk({ priceMonthly: 2199 }), null, { ...DEFAULT_WEIGHTS, price: 0 }, 2200, NOW);
    expect(s.outOf).toBe(6);
  });
  it("valida pesos", () => {
    expect(WeightsSchema.safeParse({ ...DEFAULT_WEIGHTS, price: 11 }).success).toBe(false);
    expect(WeightsSchema.parse({ ...DEFAULT_WEIGHTS, price: "3" }).price).toBe(3);
  });
});
