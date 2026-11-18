import { describe, expect, it } from "vitest";
import { cardAddress, decodeDaftMedia, isListingPhoto, parseDaftDetailHtml, parseDaftSearchHtml, totalResults } from "@/collect/connectors/daft-html";
import { pageUrl, parseDaftDetail, parseDaftSearch } from "@/collect/connectors/daft";
import { normalizeRawListing } from "@/domain/normalize";
import { AGENT_LOGO, DELISTED_HTML, DETAIL_HTML, PHOTO_A, PHOTO_A_BIG, SEARCH_HTML } from "./fixtures/daft-real";

describe("Daft — estrutura real da busca", () => {
  const listings = parseDaftSearchHtml(SEARCH_HTML);
  const byId = Object.fromEntries(listings.map((l) => [l.externalId, l]));

  it("acha todos os anúncios com preço; empreendimento vira um registro por tipo de unidade", () => {
    expect(Object.keys(byId).sort()).toEqual(["5899685", "5900743", "6677801", "6686394", "6719769"]);
    expect(byId["5899684"]).toBeUndefined(); // card do empreendimento (sem preço) não é um imóvel
    expect(byId["5899685"]).toMatchObject({ priceText: "€2,150 per month", bedrooms: 1, bathrooms: 1, developmentName: "Occu Hayfield", addressText: "Occu Hayfield, Churchview Road, Killiney, Co. Dublin" });
  });
  it("endereço sem o nome do anunciante", () => {
    expect(byId["6719769"].addressText).toBe("13 Glandore Court, Glandore Park, Monkstown, Co. Dublin");
    expect(byId["6677801"].addressText).toBe("26 Brickfield Drive, Honey Park, Dun Laoghaire, Co Dublin");
    expect(byId["6719769"].url).toBe("https://www.daft.ie/for-rent/13-glandore-court-glandore-park-monkstown-co-dublin/6719769");
  });
  it("foto do card, sem logos de anunciante", () => {
    expect(byId["6719769"].photoUrls).toEqual([PHOTO_A]);
    expect(isListingPhoto(AGENT_LOGO)).toBe(false);
    expect(decodeDaftMedia(PHOTO_A)).toMatchObject({ fit: "cover", width: 360, key: "d/5/a.JPEG" });
  });
  it("studio com '1 Bed' e preço normalizado", () => {
    const n = normalizeRawListing(byId["6686394"]);
    expect(n).toMatchObject({ propertyType: "studio", priceMonthly: 1850, neighbourhood: "Dún Laoghaire", sharedFacilities: false });
  });
  it("total de resultados e paginação real (?page=2)", () => {
    expect(totalResults(SEARCH_HTML)).toBe(39);
    expect(pageUrl("https://www.daft.ie/property-for-rent/dun-laoghaire-dublin", 1)).toBe("https://www.daft.ie/property-for-rent/dun-laoghaire-dublin?page=2");
    expect(pageUrl("https://www.daft.ie/property-for-rent/dun-laoghaire-dublin?page=3", 0)).toBe("https://www.daft.ie/property-for-rent/dun-laoghaire-dublin");
  });
  it("parseDaftSearch usa os cards quando não há JSON embutido", () => {
    expect(parseDaftSearch(SEARCH_HTML).extractor).toBe("html-cards");
  });
  it.each([
    ["Logo Occu Leasing Team Negotiator Image Occu Fairway, Fairway Drive, Dun Laoghaire, Co. Dublin Occu Fairway, Fairway Drive, Dun Laoghaire, Co. Dublin", "Occu Fairway, Fairway Drive, Dun Laoghaire, Co. Dublin"],
    ["Elton Court, Sandycove, Sandycove, Co. Dublin Eileen Sheehy Stillorgan at Daft.ie Elton Court, Sandycove, Sandycove, Co. Dublin €3,000 per month", "Elton Court, Sandycove, Sandycove, Co. Dublin"],
  ])("cardAddress: %s", (t, a) => expect(cardAddress(t)).toBe(a));
});

describe("Daft — estrutura real do anúncio", () => {
  const url = "https://www.daft.ie/for-rent/13-glandore-court-glandore-park-monkstown-co-dublin/6719769";
  it("extrai tudo que o briefing pede", () => {
    const d = parseDaftDetailHtml(DETAIL_HTML, url);
    expect(d).toMatchObject({
      delisted: false, address: "13 Glandore Court, Glandore Park, Monkstown, Co. Dublin", priceText: "€2,000 per month",
      bedrooms: 1, bathrooms: 1, propertyTypeText: "Apartment", availableFrom: "Immediately", furnished: "Yes", lease: "No Minimum",
      lat: 53.287531, lng: -6.148143, agentName: "Daniel Maher", agentPhone: "01 288 3688", daftId: "26719769", listedOn: "11/11/2026",
    });
    expect(d.description).toContain("private, gated development");
    expect(d.features).toEqual(["Alarm", "Central Heating", "Dishwasher", "Microwave", "Parking", "Washing Machine"]);
    expect(d.photos).toContain(PHOTO_A_BIG);
    expect(d.photos.some((p) => p.includes("logo"))).toBe(false);
  });
  it("detalhe completa o registro da busca e normaliza", () => {
    const [card] = parseDaftSearchHtml(SEARCH_HTML).filter((l) => l.externalId === "6719769");
    const full = normalizeRawListing(parseDaftDetail(DETAIL_HTML, card, url));
    expect(full).toMatchObject({ furnished: true, lat: 53.287531, availableFrom: "Immediately", neighbourhood: "Monkstown", agentPhone: "01 288 3688" });
    expect(full.description).toContain("Glandore Court");
    expect(full.photoUrls.length).toBeGreaterThanOrEqual(2);
  });
  it("anúncio redirecionado para a busca é marcado como removido", () => {
    const [card] = parseDaftSearchHtml(SEARCH_HTML).filter((l) => l.externalId === "6686394");
    const r = parseDaftDetail(DELISTED_HTML, card, "https://www.daft.ie/property-for-rent/dun-laoghaire-dublin");
    expect(normalizeRawListing(r).availabilityStatus).toBe("removed");
  });
});
