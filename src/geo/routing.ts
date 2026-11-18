import type { LatLng } from "./distance";
import { describeFetchError } from "./net";

export interface CommuteResult {
  minutes: number;
  mode: "transit" | "walk";
  summary: string;
  provider: string;
  departure: string;
}

export interface RoutingProvider {
  readonly name: string;
  commute(origin: LatLng, destination: LatLng, departure: Date): Promise<CommuteResult | null>;
}

/**
 * Próxima segunda-feira às 08:15 em Dublin. Os planejadores de transporte só têm horários
 * para datas próximas; o horário típico de ida à aula é o que importa.
 */
export function nextWeekdayMorning(now = new Date()): Date {
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  // 08:15 em Dublin: UTC+0 no inverno, UTC+1 no verão (Europe/Dublin).
  const month = d.getUTCMonth();
  const summer = month >= 3 && month <= 9;
  d.setUTCHours(summer ? 7 : 8, 15, 0, 0);
  return d;
}

interface GStep { travelMode?: string; staticDuration?: string; transitDetails?: { transitLine?: { nameShort?: string; name?: string; vehicle?: { type?: string } } } }
interface GRoute { duration?: string; legs?: { steps?: GStep[] }[] }

const VEHICLE: Record<string, string> = { HEAVY_RAIL: "DART/trem", COMMUTER_TRAIN: "DART/trem", RAIL: "DART/trem", BUS: "Ônibus", TRAM: "Luas", LIGHT_RAIL: "Luas" };
const secs = (s?: string) => (s ? Number(s.replace("s", "")) : 0);

export function summarizeGoogleRoute(route: GRoute): string {
  const parts: { label: string; s: number }[] = [];
  for (const step of route.legs?.[0]?.steps ?? []) {
    const label = step.travelMode === "WALK" ? "Caminhada"
      : `${VEHICLE[step.transitDetails?.transitLine?.vehicle?.type ?? ""] ?? "Transporte"}${step.transitDetails?.transitLine?.nameShort ? ` ${step.transitDetails.transitLine.nameShort}` : ""}`;
    const last = parts.at(-1);
    if (last && last.label === label) last.s += secs(step.staticDuration);
    else parts.push({ label, s: secs(step.staticDuration) });
  }
  return parts.map((p) => `${p.label} ${Math.max(1, Math.round(p.s / 60))} min`).join(" → ");
}

/** Google Routes API (computeRoutes). Calcula transporte público e caminhada; fica com o mais rápido. */
export class GoogleRoutesProvider implements RoutingProvider {
  readonly name = "google-routes";
  constructor(private opts: { apiKey: string; fetchImpl?: typeof fetch }) {}

  private async route(origin: LatLng, destination: LatLng, mode: "TRANSIT" | "WALK", departure: Date): Promise<GRoute | null> {
    const res = await (this.opts.fetchImpl ?? fetch)("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": this.opts.apiKey,
        "X-Goog-FieldMask": "routes.duration,routes.legs.steps.travelMode,routes.legs.steps.staticDuration,routes.legs.steps.transitDetails.transitLine",
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        travelMode: mode,
        ...(mode === "TRANSIT" ? { departureTime: departure.toISOString() } : {}),
        languageCode: "en-IE",
        units: "METRIC",
      }),
    }).catch((e) => { throw new Error(describeFetchError(e, "routes.googleapis.com")); });
    if (!res.ok) throw new Error(`Google Routes HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = (await res.json()) as { routes?: GRoute[] };
    return body.routes?.[0] ?? null;
  }

  async commute(origin: LatLng, destination: LatLng, departure: Date): Promise<CommuteResult | null> {
    const [t, w] = await Promise.allSettled([
      this.route(origin, destination, "TRANSIT", departure),
      this.route(origin, destination, "WALK", departure),
    ]);
    // Erro de rede/API NÃO é "rota não encontrada": antes virava null e o imóvel ficava marcado para sempre.
    // Agora o erro sobe, nada é gravado e o imóvel é tentado de novo na próxima vez.
    if (t.status === "rejected") throw new Error(`transporte público — ${t.reason instanceof Error ? t.reason.message : t.reason}`);
    if (w.status === "rejected" && !t.value) throw new Error(`caminhada — ${w.reason instanceof Error ? w.reason.message : w.reason}`);
    const transit = t.value;
    const walk = w.status === "fulfilled" ? w.value : null;
    const options = [
      transit?.duration ? { r: transit, mode: "transit" as const } : null,
      walk?.duration ? { r: walk, mode: "walk" as const } : null,
    ].filter((x): x is { r: GRoute; mode: "transit" | "walk" } => !!x);
    if (!options.length) return null;
    options.sort((a, b) => secs(a.r.duration) - secs(b.r.duration));
    const best = options[0];
    return {
      minutes: Math.round(secs(best.r.duration) / 60),
      mode: best.mode,
      summary: best.mode === "walk" ? "Caminhada" : summarizeGoogleRoute(best.r),
      provider: this.name,
      departure: departure.toISOString(),
    };
  }
}
