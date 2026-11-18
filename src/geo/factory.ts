import { NominatimGeocoder } from "./geocode";
import { GoogleRoutesProvider } from "./routing";
import { OverpassStops } from "./stops";
import type { GeoDeps } from "./enrich";

/** Nominatim e Overpass são gratuitos e não exigem chave; rotas exigem GOOGLE_ROUTES_API_KEY. */
export function createGeoDeps(): GeoDeps {
  return {
    geocoder: process.env.GEOCODER_DISABLED === "1" ? undefined : new NominatimGeocoder({ email: process.env.NOMINATIM_EMAIL || undefined }),
    stops: process.env.OVERPASS_DISABLED === "1" ? undefined : new OverpassStops(),
    routing: process.env.GOOGLE_ROUTES_API_KEY ? new GoogleRoutesProvider({ apiKey: process.env.GOOGLE_ROUTES_API_KEY }) : undefined,
  };
}
