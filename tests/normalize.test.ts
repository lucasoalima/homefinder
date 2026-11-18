import { describe, expect, it } from "vitest";
import { detectArea, eircodeRoutingKey } from "@/domain/areas";
import { canonicalizeUrl, normalizePropertyType, normalizeRawListing, parseFurnished, parsePrice } from "@/domain/normalize";

describe("parsePrice", () => {
  it.each([
    ["€1,950 per month", 1950, "month"],
    ["€1.950 / mês", 1950, "month"],
    ["2100", 2100, "month"],
    ["€1,950.00 monthly", 1950, "month"],
  ])("%s", (raw, monthly, basis) => {
    expect(parsePrice(raw)).toMatchObject({ monthly, basis, derived: false });
  });
  it("converte semanal e marca como derivado", () => {
    expect(parsePrice("€380 per week")).toEqual({ monthly: 1647, basis: "week", derived: true });
  });
  it("POA e vazio => null (nunca inventa)", () => {
    expect(parsePrice("Price on application").monthly).toBeNull();
    expect(parsePrice(undefined).monthly).toBeNull();
  });
});

describe("normalizePropertyType", () => {
  it.each([
    ["Studio", "studio"], ["2 bed apartment", "apartment"], ["Semi-detached house", "house"],
    ["House share", "house_share"], ["Double room", "room"], ["Homestay with host family", "host_family"],
    ["", "unknown"],
  ])("%s -> %s", (raw, t) => expect(normalizePropertyType(raw)).toBe(t));
});

describe("áreas e Eircode", () => {
  it("detecta bairro com ou sem acento", () => {
    expect(detectArea("12 Sample Lane, Dun Laoghaire")).toBe("Dún Laoghaire");
    expect(detectArea("Glenageary Road")).toBe("Glenageary");
    expect(detectArea("Rathmines")).toBeNull();
  });
  it("extrai chave de roteamento", () => {
    expect(eircodeRoutingKey("A96 H5X6")).toBe("A96");
    expect(eircodeRoutingKey("D18 X2Y3")).toBe("D18");
    expect(eircodeRoutingKey("12345")).toBeNull();
  });
});

describe("normalizeRawListing", () => {
  it("canonicaliza URL e rejeita entrada inválida", () => {
    expect(canonicalizeUrl("https://WWW.Example.com/a/?utm_source=x&b=1#top")).toBe("https://example.com/a?b=1");
    expect(() => normalizeRawListing({ title: "x" })).toThrow();
  });
  it("produz modelo consistente", () => {
    const n = normalizeRawListing({
      sourceKey: "t", externalId: "1", url: "https://example.com/l/1", title: "Studio in Sandycove",
      priceText: "€1,600 pcm", description: "Furnished. No pets.",
    });
    expect(n).toMatchObject({ propertyType: "studio", priceMonthly: 1600, neighbourhood: "Sandycove", furnished: true, petPolicy: "prohibited" });
  });
  it("parseFurnished distingue unfurnished", () => {
    expect(parseFurnished("Unfurnished")).toBe(false);
    expect(parseFurnished("part furnished")).toBe(true);
    expect(parseFurnished("n/a")).toBeNull();
  });
});

describe("quarto anunciado como apartamento (caso real do Daft)", () => {
  // Daft 6553799 (StudentHouse), coletado em 14/11/2026: card "1 Bed Apartment", URL com "-single-room-",
  // descrição "High quality first floor single room for €261 per person per week."
  const base = { sourceKey: "daft", externalId: "6553798-6553799", title: "1 Bed Apartment — Stillorgan Road, Stillorgan Road, Blackrock, Co. Dublin", propertyTypeText: "Apartment", priceText: "€261 per week", wholePropertySection: true };
  it("URL do anúncio com 'single-room' = quarto, excluído (instalações compartilhadas)", () => {
    const n = normalizeRawListing({ ...base, url: "https://www.daft.ie/for-rent/-single-room-stillorgan-road-stillorgan-road-blackrock-co-dublin/6553799" });
    expect(n.propertyType).toBe("room");
    expect(n.sharedFacilities).toBe(true);
  });
  it("descrição 'single room … per person' = quarto, mesmo com URL neutra", () => {
    const n = normalizeRawListing({ ...base, url: "https://www.daft.ie/for-rent/x/6553799", description: "High quality first floor single room for €261 per person per week." });
    expect(n.propertyType).toBe("room");
  });
  it("apartamento inteiro com 'double bedroom' e 'single bedroom' continua apartamento", () => {
    const n = normalizeRawListing({ ...base, url: "https://www.daft.ie/for-rent/x/1", priceText: "€2,000 per month", description: "Two bed apartment: one double bedroom and one single bedroom, separate bathroom." });
    expect(n.propertyType).toBe("apartment");
  });
});
