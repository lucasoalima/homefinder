export interface LatLng { lat: number; lng: number }

/** Distância em linha reta (metros). Não é tempo de viagem — nunca convertida em minutos. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Caixa que cobre a área de busca (Booterstown/Sandyford → Bray). Usada para recusar geocodificações absurdas. */
export const SEARCH_BOUNDS = { south: 53.17, north: 53.32, west: -6.27, east: -6.08 };
export const inSearchBounds = (p: LatLng) =>
  p.lat >= SEARCH_BOUNDS.south && p.lat <= SEARCH_BOUNDS.north && p.lng >= SEARCH_BOUNDS.west && p.lng <= SEARCH_BOUNDS.east;
