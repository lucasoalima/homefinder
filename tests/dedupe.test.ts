import { describe, expect, it } from "vitest";
import { compareListings, type DedupeCandidate } from "@/domain/dedupe";

const c = (p: Partial<DedupeCandidate>): DedupeCandidate => ({
  canonicalUrl: null, developmentName: null, unit: null, addressLine: null, eircode: null,
  propertyType: "apartment", bedrooms: 1, priceMonthly: 1900, ...p,
});

describe("compareListings", () => {
  it("mesma URL canônica => same", () => {
    expect(compareListings(c({ canonicalUrl: "u" }), c({ canonicalUrl: "u" })).verdict).toBe("same");
  });
  it("nunca une unidades diferentes do mesmo empreendimento", () => {
    expect(compareListings(c({ developmentName: "Hali", unit: "12" }), c({ developmentName: "Hali", unit: "14" })).verdict).toBe("different");
  });
  it("mesmo empreendimento e unidade em portais diferentes => same", () => {
    expect(compareListings(c({ developmentName: "Example Court", unit: "Apt 4" }), c({ developmentName: "example court", unit: "4" })).verdict).toBe("same");
  });
  it("mesmo Eircode => same; Eircodes diferentes => different", () => {
    expect(compareListings(c({ eircode: "A96 X1Y2" }), c({ eircode: "a96x1y2" })).verdict).toBe("same");
    expect(compareListings(c({ eircode: "A96 X1Y2" }), c({ eircode: "A96 X1Y3" })).verdict).toBe("different");
  });
  it("mesmo empreendimento sem unidade => possível duplicata (revisão manual)", () => {
    expect(compareListings(c({ developmentName: "Mock Quarter" }), c({ developmentName: "Mock Quarter", unit: "3" })).verdict).toBe("possible");
  });
  it("mesmo empreendimento com quartos diferentes => different", () => {
    expect(compareListings(c({ developmentName: "Mock Quarter" }), c({ developmentName: "Mock Quarter", bedrooms: 2 })).verdict).toBe("different");
  });
  it("mesma casa pelo endereço normalizado", () => {
    expect(compareListings(
      c({ propertyType: "house", addressLine: "7 Placeholder Road, Monkstown, Co. Dublin" }),
      c({ propertyType: "house", addressLine: "7 placeholder rd monkstown" }),
    ).verdict).toBe("same");
  });
});
