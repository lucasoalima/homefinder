import { haversineMeters, type LatLng } from "./distance";
import { describeFetchError } from "./net";

export const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

export interface NearbyTransit {
  rail: { name: string; meters: number } | null;
  busStopsWithin400m: number;
  provider: string;
}

export interface TransitStopsProvider {
  readonly name: string;
  nearby(p: LatLng): Promise<NearbyTransit>;
}

/** Overpass API (dados do OpenStreetMap): estações de trem/DART e Luas em 2 km, paradas de ônibus em 400 m. */
export class OverpassStops implements TransitStopsProvider {
  readonly name = "overpass-osm";
  constructor(private opts: { baseUrl?: string; fetchImpl?: typeof fetch } = {}) {}

  async nearby(p: LatLng): Promise<NearbyTransit> {
    const q = `[out:json][timeout:25];
(
  node(around:2000,${p.lat},${p.lng})[railway=station];
  node(around:2000,${p.lat},${p.lng})[railway=halt];
  node(around:2000,${p.lat},${p.lng})[railway=tram_stop];
  node(around:400,${p.lat},${p.lng})[highway=bus_stop];
);
out body;`;
    // Servidor principal + espelhos públicos oficiais da lista do OSM: se um falhar (rede, 429, 504), tenta o próximo.
    const endpoints = this.opts.baseUrl ? [this.opts.baseUrl] : OVERPASS_ENDPOINTS;
    const errors: string[] = [];
    let res: Response | null = null;
    for (const url of endpoints) {
      const host = new URL(url).host;
      try {
        const r = await (this.opts.fetchImpl ?? fetch)(url, {
          method: "POST",
          body: new URLSearchParams({ data: q }),
          headers: { "User-Agent": "HomeFinder/0.3 (personal rental search)" },
          signal: AbortSignal.timeout(15_000),
        });
        if (r.ok) { res = r; break; }
        errors.push(`${host}: HTTP ${r.status}`);
      } catch (e) { errors.push(describeFetchError(e, host)); }
    }
    if (!res) throw new Error(`Overpass indisponível — ${errors.join("; ")}`);
    const { elements } = (await res.json()) as { elements: { lat: number; lon: number; tags?: Record<string, string> }[] };
    let rail: NearbyTransit["rail"] = null;
    let bus = 0;
    for (const e of elements) {
      const t = e.tags ?? {};
      if (t.highway === "bus_stop") { bus++; continue; }
      if (t.railway) {
        const meters = haversineMeters(p, { lat: e.lat, lng: e.lon });
        const label = `${t.name ?? "Estação"}${t.railway === "tram_stop" ? " (Luas)" : ""}`;
        if (!rail || meters < rail.meters) rail = { name: label, meters };
      }
    }
    return { rail, busStopsWithin400m: bus, provider: this.name };
  }
}
