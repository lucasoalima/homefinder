import { inSearchBounds, SEARCH_BOUNDS, type LatLng } from "./distance";
import { describeFetchError } from "./net";

export interface GeocodeResult extends LatLng {
  /** verified = casou endereço/prédio; approximate = só rua, bairro ou Eircode parcial. */
  precision: "verified" | "approximate";
  label: string;
  provider: string;
}

export interface Geocoder {
  readonly name: string;
  geocode(query: string): Promise<GeocodeResult | null>;
}

const PRECISE = new Set(["house", "building", "apartments", "residential", "detached", "terrace", "semidetached_house", "school", "college", "language_school"]);

/**
 * Nominatim (OpenStreetMap). Política de uso: máx. 1 req/s, User-Agent identificável, cache dos resultados.
 * Restrito à Irlanda e priorizando a caixa da área de busca.
 */
export class NominatimGeocoder implements Geocoder {
  readonly name = "nominatim";
  private last = 0;
  constructor(private opts: { baseUrl?: string; email?: string; fetchImpl?: typeof fetch; minIntervalMs?: number } = {}) {}

  async geocode(query: string): Promise<GeocodeResult | null> {
    const wait = (this.opts.minIntervalMs ?? 1100) - (Date.now() - this.last);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    const u = new URL("/search", this.opts.baseUrl ?? "https://nominatim.openstreetmap.org");
    u.searchParams.set("q", query);
    u.searchParams.set("format", "jsonv2");
    u.searchParams.set("countrycodes", "ie");
    u.searchParams.set("limit", "3");
    u.searchParams.set("viewbox", `${SEARCH_BOUNDS.west},${SEARCH_BOUNDS.north},${SEARCH_BOUNDS.east},${SEARCH_BOUNDS.south}`);
    if (this.opts.email) u.searchParams.set("email", this.opts.email);
    const res = await (this.opts.fetchImpl ?? fetch)(u, {
      headers: { "User-Agent": "HomeFinder/0.3 (personal rental search)", "Accept-Language": "en-IE" },
      signal: AbortSignal.timeout(15_000),
    }).catch((e) => { throw new Error(describeFetchError(e, "nominatim.openstreetmap.org")); });
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const rows = (await res.json()) as { lat: string; lon: string; display_name: string; type?: string; addresstype?: string; category?: string }[];
    for (const r of rows) {
      const p = { lat: Number(r.lat), lng: Number(r.lon) };
      if (!inSearchBounds(p)) continue; // "Monkstown" também existe em Cork: descarta fora da área
      const precise = PRECISE.has(r.type ?? "") || PRECISE.has(r.addresstype ?? "");
      return { ...p, precision: precise ? "verified" : "approximate", label: r.display_name, provider: this.name };
    }
    return null;
  }
}

/** Monta consultas do mais específico ao mais genérico. */
export function geocodeQueries(l: { addressLine: string | null; eircode: string | null; neighbourhood: string | null; developmentName: string | null }): string[] {
  const q: string[] = [];
  const addr = l.addressLine?.replace(/\b(apt|apartment|unit|flat)\s*[\w-]+,?\s*/gi, "").trim();
  if (l.eircode && /^[A-Z]\d{2}\s?[A-Z0-9]{4}$/i.test(l.eircode)) q.push(l.eircode);
  if (addr) q.push(`${addr}, Dublin, Ireland`);
  if (l.developmentName && l.neighbourhood) q.push(`${l.developmentName}, ${l.neighbourhood}, Ireland`);
  return [...new Set(q)];
}
