import { describe, expect, it } from "vitest";
import type { Listing } from "@/db/schema";
import { buildEnquiry, isValidEmail, mailtoUrl, propertyLabel } from "@/domain/email";
import { emptyFinancialRequirements } from "@/domain/types";

const H = { arrivalDate: "2027-02-13", desiredMoveIn: "2027-02-22" };
const S = { name: "Lucas" };
function mk(p: Partial<Listing> = {}): Listing {
  return {
    id: 1, isSample: false, sourceId: 1, agencyId: 1, externalId: "1", canonicalUrl: "https://www.daft.ie/for-rent/x/1", title: "Apt 31, Mock Quarter, Cherrywood",
    developmentName: "Hali Cherrywood", unit: "31", addressLine: "Grand Parade, Cherrywood, Co. Dublin", neighbourhood: "Cherrywood", city: "Dublin", eircode: null,
    lat: null, lng: null, geoStatus: "unverified", commuteMinutes: null, commuteProvider: null, commuteSummary: null, commuteCheckedAt: null, geoSource: null,
    nearestRailName: null, nearestRailMeters: null, busStopsWithin400m: null, propertyType: "apartment", sharedFacilities: false, bedrooms: 1, bathrooms: 1,
    areaSqm: null, priceMonthly: 2100, currency: "EUR", priceRaw: null, deposit: null, furnished: null, availableFrom: null, availabilityStatus: "available",
    petPolicy: "not_stated", petEvidence: null, financialRequirements: null, description: null, publishedAt: null, firstSeenAt: "", lastCheckedAt: "",
    duplicateOfId: null, possibleDuplicateOfId: null, missedRuns: 0, userStatus: "none", contactStatus: "not_contacted", createdAt: "", updatedAt: "", ...p,
  };
}

describe("buildEnquiry", () => {
  it("assunto no formato do briefing com empreendimento e unidade", () => {
    expect(buildEnquiry([mk()], { name: "Hali" }, S, H).subject).toBe("Rental Enquiry – Unit 31, Hali Cherrywood – February 2027");
  });
  it("menciona fatos corretos do anúncio e do casal", () => {
    const { body } = buildEnquiry([mk()], { name: "Hali" }, S, H);
    expect(body).toMatch(/^Dear Hali team,/);
    expect(body).toContain("arrive in Ireland on 13 February 2027");
    expect(body).toContain("move in around 22 February 2027");
    expect(body).toContain("advertised at €2,100 per month");
    expect(body).toContain("Grand Parade, Cherrywood");
    expect(body).toContain("https://www.daft.ie/for-rent/x/1");
    expect(body).toContain("Brazilian couple");
    expect(body).not.toMatch(/6,?000|€6/); // valor das economias nunca vai no e-mail
  });
  it("inclui as 6 perguntas financeiras e as demais quando nada foi respondido", () => {
    const { body, skipped } = buildEnquiry([mk()], null, S, H);
    for (const q of ["without current employment", "bank statements", "minimum monthly income", "guarantor", "documents issued in Brazil", "PPS number and IRP"]) expect(body).toContain(q);
    for (const q of ["two cats", "still current", "deposit", "additional fees", "available around", "remotely", "furnished", "parking"]) expect(body).toContain(q);
    expect(skipped).toHaveLength(0);
    expect(body).toMatch(/^Hello,/);
  });
  it("não repete o que o anúncio já respondeu", () => {
    const fin = emptyFinancialRequirements();
    fin.requiresGuarantor = { status: "confirmed", value: false, evidence: "No guarantor needed" };
    const { body, skipped } = buildEnquiry([mk({ petPolicy: "two_cats_allowed", deposit: 2100, furnished: true, description: "Underground parking included", financialRequirements: fin })], null, S, H);
    expect(body).not.toContain("guarantor required");
    expect(body).not.toMatch(/cats be (allowed|accepted)/);
    expect(body).not.toContain("What deposit");
    expect(body).not.toContain("Is parking available");
    expect(body).toContain("furnished"); // aparece como fato, não como pergunta
    expect(body).not.toContain("Is the property furnished");
    expect(skipped.length).toBe(5);
  });
  it("pet-friendly genérico pede confirmação para dois gatos", () => {
    expect(buildEnquiry([mk({ petPolicy: "pet_friendly_unconfirmed" })], null, S, H).body).toContain("would two cats be accepted");
  });
  it("preço desconhecido não é inventado", () => {
    const { body } = buildEnquiry([mk({ priceMonthly: null })], null, S, H);
    expect(body).not.toContain("advertised at");
    expect(body).toContain("What is the current monthly rent?");
  });
  it("agrupa vários imóveis da mesma imobiliária num e-mail", () => {
    const d = buildEnquiry([mk(), mk({ id: 2, unit: "40", priceMonthly: 2150 })], { name: "Hali" }, S, H);
    expect(d.subject).toBe("Rental Enquiry – 2 properties – February 2027");
    expect(d.body).toContain("Unit 31, Hali Cherrywood");
    expect(d.body).toContain("Unit 40, Hali Cherrywood");
    expect(d.body).toContain("Are the advertised rents still current?");
  });
  it("numeração contínua entre blocos", () => {
    const { body } = buildEnquiry([mk()], null, S, H);
    expect(body).toMatch(/^6\. Are a PPS/m);
    expect(body).toMatch(/^7\. We have two cats/m);
  });
});

describe("utilitários", () => {
  it("rótulo do imóvel", () => {
    expect(propertyLabel({ developmentName: null, unit: null, addressLine: "7 Road, Bray", title: "x" })).toBe("7 Road, Bray");
    expect(propertyLabel({ developmentName: "Court", unit: "Apt 4", addressLine: null, title: "x" })).toBe("Apt 4, Court");
  });
  it("mailto codifica assunto e corpo", () => {
    const u = mailtoUrl("a@b.ie", "Rental Enquiry – X", "Line 1\nLine 2 & more");
    expect(u.startsWith("mailto:a@b.ie?subject=Rental%20Enquiry%20%E2%80%93%20X&body=Line%201%0ALine%202%20%26%20more")).toBe(true);
  });
  it("valida e-mail", () => {
    expect(isValidEmail("lettings@agency.ie")).toBe(true);
    expect(isValidEmail("not an email")).toBe(false);
  });
});
