import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, runMigrations, type DB } from "@/db/client";
import { listings, sources } from "@/db/schema";
import { seed } from "@/db/seed";
import { haversineMeters, inSearchBounds } from "@/geo/distance";
import { enrichGeo, getSchoolLocation } from "@/geo/enrich";
import { geocodeQueries, NominatimGeocoder, type Geocoder } from "@/geo/geocode";
import { GoogleRoutesProvider, nextWeekdayMorning, summarizeGoogleRoute, type RoutingProvider } from "@/geo/routing";
import { OverpassStops, type TransitStopsProvider } from "@/geo/stops";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("distância e limites", () => {
  it("haversine ~1,1 km entre dois pontos de Dún Laoghaire", () => {
    const d = haversineMeters({ lat: 53.2944, lng: -6.1339 }, { lat: 53.2845, lng: -6.1339 });
    expect(d).toBeGreaterThan(1050);
    expect(d).toBeLessThan(1150);
  });
  it("Monkstown de Cork fica fora da área de busca", () => {
    expect(inSearchBounds({ lat: 51.85, lng: -8.33 })).toBe(false);
    expect(inSearchBounds({ lat: 53.29, lng: -6.13 })).toBe(true);
  });
});

describe("geocodificação", () => {
  it("monta consultas do mais específico ao genérico, sem número de apartamento", () => {
    expect(geocodeQueries({ addressLine: "Apt 4, Example Court, Glasthule", eircode: "A96 X1Y2", neighbourhood: "Glasthule", developmentName: "Example Court" }))
      .toEqual(["A96 X1Y2", "Example Court, Glasthule, Dublin, Ireland", "Example Court, Glasthule, Ireland"]);
  });
  it("Nominatim: descarta resultado fora da área e classifica precisão", async () => {
    const fetchImpl = vi.fn(async () => json([
      { lat: "51.85", lon: "-8.33", display_name: "Monkstown, Cork", type: "village" },
      { lat: "53.29", lon: "-6.16", display_name: "Monkstown, Dublin", type: "suburb" },
    ]));
    const g = new NominatimGeocoder({ fetchImpl: fetchImpl as unknown as typeof fetch, minIntervalMs: 0 });
    const r = await g.geocode("Monkstown");
    expect(r).toMatchObject({ lat: 53.29, precision: "approximate" });
    const url = new URL(String((fetchImpl.mock.calls[0] as unknown[])[0]));
    expect(url.searchParams.get("countrycodes")).toBe("ie");
  });
});

describe("transporte próximo (Overpass)", () => {
  it("acha a estação mais próxima e conta paradas de ônibus", async () => {
    const fetchImpl = async () => json({ elements: [
      { lat: 53.2950, lng: 0, lon: -6.1350, tags: { railway: "station", name: "Dún Laoghaire" } },
      { lat: 53.2800, lon: -6.1200, tags: { railway: "station", name: "Glenageary" } },
      { lat: 53.2905, lon: -6.1340, tags: { highway: "bus_stop" } },
      { lat: 53.2906, lon: -6.1341, tags: { highway: "bus_stop" } },
    ] });
    const n = await new OverpassStops({ fetchImpl: fetchImpl as unknown as typeof fetch }).nearby({ lat: 53.2905, lng: -6.1345 });
    expect(n.rail?.name).toBe("Dún Laoghaire");
    expect(n.busStopsWithin400m).toBe(2);
  });
});

describe("rotas", () => {
  it("próxima segunda às 08:15 de Dublin (inverno = UTC)", () => {
    const d = nextWeekdayMorning(new Date("2026-11-14T12:00:00Z")); // sábado
    expect(d.toISOString()).toBe("2026-11-16T08:15:00.000Z");
  });
  it("resume os trechos e escolhe o mais rápido entre transporte e caminhada", async () => {
    const transit = { duration: "1260s", legs: [{ steps: [
      { travelMode: "WALK", staticDuration: "240s" }, { travelMode: "WALK", staticDuration: "120s" },
      { travelMode: "TRANSIT", staticDuration: "480s", transitDetails: { transitLine: { vehicle: { type: "HEAVY_RAIL" }, nameShort: "DART" } } },
      { travelMode: "WALK", staticDuration: "300s" },
    ] }] };
    expect(summarizeGoogleRoute(transit)).toBe("Caminhada 6 min → DART/trem DART 8 min → Caminhada 5 min");
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const mode = JSON.parse(String(init?.body)).travelMode;
      return json({ routes: [mode === "TRANSIT" ? transit : { duration: "1500s" }] });
    });
    const r = await new GoogleRoutesProvider({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch }).commute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, new Date());
    expect(r).toMatchObject({ minutes: 21, mode: "transit", provider: "google-routes" });
  });
  it("sem rota em nenhum modo => null (nunca estima)", async () => {
    const r = await new GoogleRoutesProvider({ apiKey: "k", fetchImpl: (async () => json({})) as unknown as typeof fetch }).commute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, new Date());
    expect(r).toBeNull();
  });
});

describe("enrichGeo", () => {
  let db: DB;
  beforeEach(() => {
    db = createDb(":memory:");
    runMigrations(db);
    seed(db);
    const src = db.select().from(sources).where(eq(sources.key, "daft")).get()!;
    db.insert(listings).values([
      { title: "With coords", sourceId: src.id, externalId: "a", propertyType: "apartment", lat: 53.29, lng: -6.14, geoStatus: "verified", geoSource: "source" },
      { title: "No coords", sourceId: src.id, externalId: "b", propertyType: "apartment", addressLine: "1 Test Road, Glenageary", neighbourhood: "Glenageary" },
      { title: "Unfindable", sourceId: src.id, externalId: "c", propertyType: "apartment" },
    ]).run();
  });

  const geocoder: Geocoder = { name: "fake", geocode: async (q) => (/clarinda|a96 h5x6/i.test(q) ? { lat: 53.2905, lng: -6.1345, precision: "verified", label: "School", provider: "fake" } : /test road/i.test(q) ? { lat: 53.28, lng: -6.13, precision: "approximate", label: "x", provider: "fake" } : null) };
  const stops: TransitStopsProvider = { name: "fake", nearby: async () => ({ rail: { name: "Sandycove & Glasthule", meters: 420 }, busStopsWithin400m: 3, provider: "fake" }) };

  it("sem provedor de rotas: localiza, acha transporte, e NÃO inventa trajeto", async () => {
    const s = await enrichGeo(db, { geocoder, stops });
    expect(s.school).toMatchObject({ lat: 53.2905 });
    expect(getSchoolLocation(db)?.lng).toBe(-6.1345);
    expect(s.geocoded).toBe(1);
    expect(s.geocodeMisses).toBe(1);
    const b = db.select().from(listings).where(eq(listings.externalId, "b")).get()!;
    expect(b).toMatchObject({ geoStatus: "approximate", nearestRailMeters: 420, busStopsWithin400m: 3, commuteMinutes: null });
    expect(db.select().from(listings).where(eq(listings.isSample, true)).all().every((l) => l.lat === null)).toBe(true);
  }, 20_000);

  it("com rotas: grava minutos, resumo e provedor; rota inexistente fica registrada como verificada", async () => {
    const routing: RoutingProvider = { name: "fake-routes", commute: async (o) => (o.lat === 53.29 ? { minutes: 18, mode: "transit", summary: "Caminhada 5 min → DART 6 min", provider: "fake-routes", departure: "" } : null) };
    const s = await enrichGeo(db, { geocoder, stops, routing });
    expect(s.commutes).toBe(1);
    expect(s.commuteMisses).toBe(1);
    const a = db.select().from(listings).where(eq(listings.externalId, "a")).get()!;
    expect(a).toMatchObject({ commuteMinutes: 18, commuteProvider: "fake-routes" });
    const b = db.select().from(listings).where(eq(listings.externalId, "b")).get()!;
    expect(b.commuteMinutes).toBeNull();
    expect(b.commuteCheckedAt).not.toBeNull();
  }, 20_000);
});

describe("erros de rede/API não viram 'rota não encontrada'", () => {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  it("Google Routes com erro no transporte público: lança (para tentar de novo), não devolve null", async () => {
    const fetchImpl = (async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }); }) as unknown as typeof fetch;
    await expect(new GoogleRoutesProvider({ apiKey: "k", fetchImpl }).commute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, new Date())).rejects.toThrow(/ECONNRESET/);
  });
  it("Google Routes respondeu sem rota (sem erro): continua null", async () => {
    const r = await new GoogleRoutesProvider({ apiKey: "k", fetchImpl: (async () => json({})) as unknown as typeof fetch }).commute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, new Date());
    expect(r).toBeNull();
  });
  it("Overpass: servidor principal fora do ar → usa o espelho", async () => {
    const hosts: string[] = [];
    const fetchImpl = (async (url: string) => {
      hosts.push(new URL(url).host);
      if (hosts.length === 1) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
      return json({ elements: [{ lat: 53.29, lon: -6.13, tags: { highway: "bus_stop" } }] });
    }) as unknown as typeof fetch;
    const r = await new OverpassStops({ fetchImpl }).nearby({ lat: 53.29, lng: -6.13 });
    expect(r.busStopsWithin400m).toBe(1);
    expect(hosts[0]).toBe("overpass-api.de");
    expect(hosts.length).toBe(2);
  });
});

describe("localização só dos imóveis que passam nos critérios", () => {
  it("quarto (excluído) não gasta consulta de transporte/trajeto; com GEO_INCLUDE_EXCLUDED processa", async () => {
    const db = createDb(":memory:"); runMigrations(db); seed(db);
    const src = db.select().from(sources).where(eq(sources.key, "daft")).get()!;
    db.insert(listings).values([
      { title: "Apt", sourceId: src.id, externalId: "ok", propertyType: "apartment", sharedFacilities: false, priceMonthly: 1900, lat: 53.29, lng: -6.14 },
      { title: "Room", sourceId: src.id, externalId: "room", propertyType: "room", sharedFacilities: true, priceMonthly: 1100, lat: 53.28, lng: -6.15 },
    ]).run();
    const seen: number[] = [];
    const stops: TransitStopsProvider = { name: "fake", nearby: async (p) => { seen.push(p.lat); return { rail: null, busStopsWithin400m: 1, provider: "fake" }; } };
    await enrichGeo(db, { stops });
    expect(seen).toEqual([53.29]);
    await enrichGeo(db, { stops, includeExcluded: true });
    expect(seen).toEqual([53.29, 53.28]);
  }, 20_000);
});
