import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { myhomePageUrl, parseMyHomeSearch } from "@/collect/connectors/myhome";
import { normalizeRawListing } from "@/domain/normalize";

/** HTML REAL do MyHome (busca de Dublin, 14/11/2026, via HTTP direto) — sem edição, só comprimido. */
/** As páginas reais não vão para o GitHub (conteúdo de terceiros). Sem elas, estes testes são pulados. */
const SNAP_DIR = path.resolve(__dirname, "fixtures/myhome-snapshots-2026-11-14");
const HAS_SNAPSHOTS = fs.existsSync(SNAP_DIR);
if (!HAS_SNAPSHOTS) console.warn(`[testes] ${path.basename(SNAP_DIR)} ausente — testes com páginas reais pulados (rode validate/probe para gerá-las).`);
const real = (f: string) => zlib.gunzipSync(fs.readFileSync(path.resolve(__dirname, "fixtures/myhome-snapshots-2026-11-14", `${f}.gz`))).toString("utf8");
const SEARCH = HAS_SNAPSHOTS ? real("search-dublin.html") : "";

describe.skipIf(!HAS_SNAPSHOTS)("MyHome real — busca (ng-state)", () => {
  const s = parseMyHomeSearch(SEARCH);
  const byId = Object.fromEntries(s.listings.map((l) => [l.externalId, l]));
  it("lê os anúncios da página, total e paginação", () => {
    expect(s.listings.length).toBeGreaterThanOrEqual(18);
    expect(s.total).toBe(505);
    expect(s.pageSize).toBe(20);
    expect(s.seoUrl).toBe("/rentals/dublin/property-to-rent");
    expect(s.localityRecognized).toBe(false); // busca de Dublin inteira, sem localidade
    expect(myhomePageUrl("https://www.myhome.ie/rentals/dublin/property-to-rent", 1)).toBe("https://www.myhome.ie/rentals/dublin/property-to-rent?page=2");
  });
  it("anúncio real: preço, endereço com Eircode, tipo, quartos, fotos e link do anúncio", () => {
    expect(byId["4952546"]).toMatchObject({
      url: "https://www.myhome.ie/rentals/brochure/89-cluain-shee-stepaside-dublin-18-d18-r590/4952546",
      priceText: "€2,550 per month", propertyTypeText: "Apartment", bedrooms: 2, bathrooms: 2, eircode: "D18 R590",
      addressText: "89 Cluain Shee, Stepaside, Dublin 18, D18 R590",
    });
    expect(byId["4952546"].photoUrls!.length).toBe(12);
    expect(byId["4952546"].photoUrls![0]).toMatch(/^https:\/\/photos-a\.propertyimages\.ie\//);
    const n = normalizeRawListing(byId["4952546"]);
    expect(n).toMatchObject({ priceMonthly: 2550, propertyType: "apartment", sharedFacilities: false });
  });
  it("anúncio em Stillorgan (bairro-alvo) é reconhecido", () => {
    expect(normalizeRawListing(byId["320316"]).neighbourhood).toBe("Stillorgan");
  });
});

describe("MyHome real — área (m²) vinda zerada ou impossível", () => {
  it("SizeStringMeters 0 ou 9 vira 'não informado' (não quebra a normalização)", async () => {
    const { myhomeResultToRaw } = await import("@/collect/connectors/myhome");
    const base = { PropertyId: 1, BrochureUrl: "/rentals/brochure/x/1", DisplayAddress: "Leona Apartments, Dun Laoghaire", PriceAsString: "€2,150 / month", PropertyClass: "LettingsToRent" };
    expect(myhomeResultToRaw({ ...base, SizeStringMeters: 0 })!.areaSqm).toBeNull();
    expect(myhomeResultToRaw({ ...base, SizeStringMeters: 9 })!.areaSqm).toBeNull();
    expect(myhomeResultToRaw({ ...base, SizeStringMeters: 72 })!.areaSqm).toBe(72);
    expect(() => normalizeRawListing(myhomeResultToRaw({ ...base, SizeStringMeters: 0 }))).not.toThrow();
  });
});
