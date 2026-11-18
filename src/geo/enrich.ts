import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import type { DB } from "@/db/client";
import { appState, listings } from "@/db/schema";
import { HOUSEHOLD } from "@/domain/types";
import { evaluateEligibility } from "@/domain/eligibility";
import { log } from "@/lib/log";
import { inSearchBounds, type LatLng } from "./distance";
import { geocodeQueries, type Geocoder } from "./geocode";
import { nextWeekdayMorning, type RoutingProvider } from "./routing";
import type { TransitStopsProvider } from "./stops";

const SCHOOL_KEY = "school_location";

export interface SchoolLocation extends LatLng { label: string; provider: string; checkedAt: string }

export function getSchoolLocation(db: DB): SchoolLocation | null {
  const row = db.select().from(appState).where(eq(appState.key, SCHOOL_KEY)).get();
  return row ? (JSON.parse(row.value) as SchoolLocation) : null;
}

/** Geocodifica a escola. Tenta os dois Eircodes publicados e o endereço; só aceita resultados em Dún Laoghaire. */
export async function resolveSchool(db: DB, geocoder: Geocoder): Promise<SchoolLocation | null> {
  const cached = getSchoolLocation(db);
  if (cached) return cached;
  for (const q of [HOUSEHOLD.school.address + ", Ireland", "A96 H5X6", "A96 E8NV", "Clarinda Park North, Dún Laoghaire"]) {
    const r = await geocoder.geocode(q).catch(() => null);
    if (r && inSearchBounds(r)) {
      const loc: SchoolLocation = { lat: r.lat, lng: r.lng, label: `${r.label} (consulta: ${q})`, provider: r.provider, checkedAt: new Date().toISOString() };
      db.insert(appState).values({ key: SCHOOL_KEY, value: JSON.stringify(loc) }).onConflictDoUpdate({ target: appState.key, set: { value: JSON.stringify(loc) } }).run();
      return loc;
    }
  }
  return null;
}

export interface GeoDeps { geocoder?: Geocoder; stops?: TransitStopsProvider; routing?: RoutingProvider; maxListings?: number; now?: Date; includeExcluded?: boolean }
export interface GeoStats { geocoded: number; geocodeMisses: number; stops: number; commutes: number; commuteMisses: number; errors: string[]; school: SchoolLocation | null }

/**
 * Completa localização, transporte próximo e trajeto até a escola dos imóveis reais.
 * Cada etapa só roda se o provedor estiver configurado; nada é estimado.
 */
export async function enrichGeo(db: DB, deps: GeoDeps): Promise<GeoStats> {
  const stats: GeoStats = { geocoded: 0, geocodeMisses: 0, stops: 0, commutes: 0, commuteMisses: 0, errors: [], school: null };
  // Antes: 100 por busca em ordem qualquer — com 250+ anúncios, metade ficava sem estação/paradas/trajeto.
  // Agora: os que passam nos critérios primeiro (mais baratos antes), e um teto maior.
  const max = deps.maxListings ?? Number(process.env.GEO_MAX_PER_RUN ?? 400);
  // Só os imóveis que passam nos critérios (os da lista). Os excluídos (quartos, acima do teto…) custavam horas
  // de consultas sem utilidade. GEO_INCLUDE_EXCLUDED=1 volta a processar todos.
  const includeExcluded = deps.includeExcluded ?? process.env.GEO_INCLUDE_EXCLUDED === "1";
  const priority = <T extends Parameters<typeof evaluateEligibility>[0] & { priceMonthly: number | null }>(rows: T[]) =>
    rows.map((l) => ({ l, ok: evaluateEligibility(l).eligible })).filter((x) => includeExcluded || x.ok)
      .sort((a, b) => Number(b.ok) - Number(a.ok) || (a.l.priceMonthly ?? 9e9) - (b.l.priceMonthly ?? 9e9)).map((x) => x.l);
  stats.school = deps.geocoder ? await resolveSchool(db, deps.geocoder) : getSchoolLocation(db);

  const active = and(eq(listings.isSample, false), isNull(listings.duplicateOfId));

  // 1) Coordenadas que faltam
  if (deps.geocoder) {
    const missing = priority(db.select().from(listings).where(and(active, or(isNull(listings.lat), isNull(listings.lng)))).all()).slice(0, max);
    for (const l of missing) {
      let hit = null;
      for (const q of geocodeQueries(l)) {
        hit = await deps.geocoder.geocode(q).catch((e) => { stats.errors.push(String(e)); return null; });
        if (hit) break;
      }
      if (!hit) { stats.geocodeMisses++; continue; }
      db.update(listings).set({ lat: hit.lat, lng: hit.lng, geoStatus: hit.precision, geoSource: hit.provider }).where(eq(listings.id, l.id)).run();
      stats.geocoded++;
    }
  }
  // Coordenadas que vieram do próprio anúncio
  db.update(listings).set({ geoSource: "source", geoStatus: "verified" })
    .where(and(active, isNull(listings.geoSource), eq(listings.geoStatus, "unverified"), sqlNotNull())).run();

  // 2) Estações e paradas próximas
  if (deps.stops) {
    const todo = priority(db.select().from(listings).where(and(active, isNull(listings.busStopsWithin400m))).all().filter((l) => l.lat !== null && l.lng !== null)).slice(0, max);
    let failsInARow = 0;
    for (const [i, l] of todo.entries()) {
      // Overpass fora do ar: em vez de esperar o tempo-limite em cada um dos 250 imóveis (horas), para e tenta na próxima vez.
      if (failsInARow >= 3) { stats.errors.push(`Overpass falhou 3 vezes seguidas — ${todo.length - i} imóveis ficam para a próxima execução`); break; }
      if (i > 0 && i % 25 === 0) log("info", "geo progress", { step: "stops", done: i, total: todo.length });
      try {
        const n = await deps.stops.nearby({ lat: l.lat!, lng: l.lng! });
        failsInARow = 0;
        db.update(listings).set({ nearestRailName: n.rail?.name ?? null, nearestRailMeters: n.rail?.meters ?? null, busStopsWithin400m: n.busStopsWithin400m }).where(eq(listings.id, l.id)).run();
        stats.stops++;
        await new Promise((r) => setTimeout(r, 1000));
      } catch (e) { failsInARow++; stats.errors.push(String(e)); }
    }
  }

  // 3) Trajeto real até a escola
  // Correção única: a versão anterior gravava erros do Google como "Rota não encontrada" (e nunca tentava de novo).
  if (deps.routing && !db.select().from(appState).where(eq(appState.key, "commute_retry_v1")).get()) {
    db.update(listings).set({ commuteCheckedAt: null, commuteSummary: null, commuteProvider: null })
      .where(and(isNull(listings.commuteMinutes), eq(listings.commuteProvider, deps.routing.name))).run();
    db.insert(appState).values({ key: "commute_retry_v1", value: new Date().toISOString() }).onConflictDoNothing().run();
  }
  if (deps.routing && stats.school) {
    const todo = priority(db.select().from(listings).where(and(active, isNull(listings.commuteCheckedAt))).all().filter((l) => l.lat !== null && l.lng !== null)).slice(0, max);
    const departure = nextWeekdayMorning(deps.now);
    for (const l of todo) {
      try {
        const c = await deps.routing.commute({ lat: l.lat!, lng: l.lng! }, stats.school, departure);
        db.update(listings).set({
          commuteMinutes: c?.minutes ?? null, commuteProvider: c?.provider ?? deps.routing.name,
          commuteSummary: c?.summary ?? "Rota não encontrada", commuteCheckedAt: new Date().toISOString(),
        }).where(eq(listings.id, l.id)).run();
        if (c) stats.commutes++; else stats.commuteMisses++;
      } catch (e) { stats.errors.push(String(e)); }
    }
  }
  log("info", "geo enrichment", { ...stats, school: !!stats.school, errors: stats.errors.length });
  return stats;
}


function sqlNotNull() { return and(isNotNull(listings.lat), isNotNull(listings.lng)); }
