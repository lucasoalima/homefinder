import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { nextTotal, pageUrl, parseDaftDetail, parseDaftSearch } from "@/collect/connectors/daft";
import { normalizeRawListing } from "@/domain/normalize";

/**
 * HTML REAL entregue pelo Daft em 14/11/2026 (via Firecrawl, proxy basic) e salvo por `npm run validate:daft`
 * em data/snapshots/. Os arquivos estão sem nenhuma edição, só comprimidos (gzip).
 * Os valores esperados foram conferidos no __NEXT_DATA__ dessas páginas.
 */
const dir = path.resolve(__dirname, "fixtures/daft-snapshots-2026-11-14");
/** As páginas reais não vão para o GitHub (conteúdo de terceiros). Sem elas, estes testes são pulados. */
const SNAP_DIR = path.resolve(__dirname, "fixtures/daft-snapshots-2026-11-14");
const HAS_SNAPSHOTS = fs.existsSync(SNAP_DIR);
if (!HAS_SNAPSHOTS) console.warn(`[testes] ${path.basename(SNAP_DIR)} ausente — testes com páginas reais pulados (rode validate/probe para gerá-las).`);
const real = (f: string) => zlib.gunzipSync(fs.readFileSync(path.join(dir, `${f}.gz`))).toString("utf8");
const SEARCH = HAS_SNAPSHOTS ? real("daft-search-dun-laoghaire-dublin.html") : "";

describe.skipIf(!HAS_SNAPSHOTS)("Daft real — busca de Dún Laoghaire", () => {
  const { listings, extractor } = parseDaftSearch(SEARCH);
  const byId = Object.fromEntries(listings.map((l) => [l.externalId, l]));

  it("lê os 20 cards do __NEXT_DATA__ e separa as 17 unidades dos 6 empreendimentos (31 registros, todos com preço)", () => {
    expect(extractor).toBe("next-data");
    expect(listings).toHaveLength(31);
    expect(listings.every((l) => l.priceText && /per month/.test(l.priceText))).toBe(true);
    expect(new Set(listings.map((l) => l.externalId)).size).toBe(31);
  });
  it("paginação: 39 resultados no total, próxima página ?page=2 (link real da página)", () => {
    expect(nextTotal(SEARCH)).toBe(39);
    expect(SEARCH).toContain('href="https://www.daft.ie/property-for-rent/dun-laoghaire-dublin?page=2"');
    expect(pageUrl("https://www.daft.ie/property-for-rent/dun-laoghaire-dublin", 1)).toBe("https://www.daft.ie/property-for-rent/dun-laoghaire-dublin?page=2");
  });
  it("unidades do empreendimento Occu Hayfield viram registros separados, com quartos e foto", () => {
    expect(byId["5899684-5899685"]).toMatchObject({ priceText: "€2,150 per month", bedrooms: 1, bathrooms: 1, propertyTypeText: "Apartment", developmentName: "Occu Hayfield, Churchview Road, Killiney, Co. Dublin" });
    expect(byId["5899684-5900743"]).toMatchObject({ priceText: "€2,750 per month", bedrooms: 2 });
    expect(byId["5899684-5899685"].url).toBe("https://www.daft.ie/for-rent/1-bed-apartment-occu-hayfield-churchview-road-killiney-co-dublin/5899685");
    expect(byId["5899684-5899685"].photoUrls?.[0]).toMatch(/^https:\/\/media\.daft\.ie\//);
  });
  it("anúncio comum: preço, quartos, coordenadas e fotos do card", () => {
    expect(byId["6719769"]).toMatchObject({ priceText: "€2,000 per month", url: "https://www.daft.ie/for-rent/13-glandore-court-glandore-park-monkstown-co-dublin/6719769", lat: 53.287531, lng: -6.148143 });
    expect(byId["6719769"].photoUrls!.length).toBeGreaterThan(0);
  });
});

describe.skipIf(!HAS_SNAPSHOTS)("Daft real — páginas de anúncio", () => {
  const { listings } = parseDaftSearch(SEARCH);
  const full = (file: string, id: string) => {
    const card = listings.find((l) => l.externalId === id)!;
    return normalizeRawListing(parseDaftDetail(real(file), card, card.url));
  };

  it("unidade de empreendimento (página com o id da unidade): descrição, 23 fotos, quadro do anúncio", () => {
    const n = full("daft-detail-4549771-4549770.html", "4549771-4549770");
    expect(n).toMatchObject({ priceMonthly: 1995, propertyType: "studio", bedrooms: 0, furnished: true, availableFrom: "Immediately", neighbourhood: "Dún Laoghaire" });
    expect(n.description).toMatch(/^Live Smarter\. Live Better\./);
    expect(n.photoUrls).toHaveLength(23);
    expect(n.lat).toBeCloseTo(53.2936, 3);
  });
  it("'No pets.' na descrição = pets proibidos; sem coordenadas no anúncio (o site não fornece)", () => {
    const n = full("daft-detail-6717187.html", "6717187");
    expect(n).toMatchObject({ priceMonthly: 2000, propertyType: "apartment", bedrooms: 1, furnished: false, petPolicy: "prohibited", lat: null });
    expect(n.photoUrls).toHaveLength(21);
  });
  it("Eircode, mobília, disponibilidade e coordenadas do anúncio real", () => {
    const n = full("daft-detail-6719769.html", "6719769");
    expect(n).toMatchObject({ priceMonthly: 2000, addressLine: "13 Glandore Court, Glandore Park, Monkstown, Co. Dublin", eircode: "A96XD74", furnished: true, availableFrom: "Immediately", neighbourhood: "Monkstown" });
    expect(n.description).toMatch(/^Casey Kennedy Estate Agents/);
    expect(n.photoUrls).toHaveLength(15);
  });
});
