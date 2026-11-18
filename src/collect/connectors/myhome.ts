import { detectArea } from "@/domain/areas";
import { collectObjects, num, str, stripTags } from "../extract/structured";
import type { FetchFail, FetchMethod } from "../types";
import type { Connector, ConnectorContext, DiscoveryResult, RawInput } from "./types";

/**
 * MyHome.ie — site Angular com renderização no servidor. Os dados vêm no <script id="ng-state"> (TransferState),
 * visto na página real de 14/11/2026 (data/snapshots/probe-myhome-*.html):
 *  - busca: chave "SEARCH_RESOLVER:<url>" com SearchResults[] (PropertyId, PriceAsString "€2,550 / month",
 *    DisplayAddress, PropertyType, NumberOfBeds, NumberOfBathrooms, Photos[], BrochureUrl…), ResultCount, Page, PageSize
 *    e Request.SearchRequest (RegionId / LocalityIds — mostram se a área da URL foi reconhecida);
 *  - paginação: ?page=2 (links reais da página);
 *  - áreas: "/rentals/dublin/property-to-rent-in-<localidade>" (padrão dos LocalityUrls da própria página).
 */
export const BASE = "https://www.myhome.ie";

export function parseNgState(html: string): Record<string, unknown> | null {
  const m = html.match(/<script id="ng-state" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]) as Record<string, unknown>; } catch { return null; }
}

export interface MyHomeSearch {
  listings: RawInput[];
  total: number | null;
  page: number;
  pageSize: number;
  /** A URL pediu uma localidade que o site reconheceu? (false = o site devolveu outra área inteira) */
  localityRecognized: boolean;
  seoUrl: string | null;
}

const photoList = (r: Record<string, unknown>): string[] => {
  const arr = Array.isArray(r.Photos) ? (r.Photos as unknown[]).filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u)) : [];
  const main = str(r.MainPhoto);
  return arr.length ? arr.slice(0, 40) : main ? [main] : [];
};

export function myhomeResultToRaw(r: Record<string, unknown>): RawInput | null {
  const id = str(r.PropertyId) ?? str(r.id);
  const path = str(r.BrochureUrl) ?? str(r.SeoUrl);
  if (!id || !path || !/\/brochure\//.test(path)) return null;
  const address = str(r.DisplayAddress)?.replace(/\s{2,}/g, " ").replace(/\s+,/g, ",").trim() ?? str(r.Address);
  const eircode = address?.match(/\b([AC-FHKNPRTV-Y]\d{2}|D6W)\s?[0-9AC-FHKNPRTV-Y]{4}\b/i)?.[0] ?? null;
  return {
    sourceKey: "myhome",
    externalId: id,
    url: BASE + path,
    title: address ?? path,
    addressText: address,
    eircode,
    priceText: str(r.PriceAsString)?.replace(/\s*\/\s*month/i, " per month").replace(/\s*\/\s*week/i, " per week") ?? null,
    propertyTypeText: str(r.PropertyType),
    bedrooms: num(r.NumberOfBeds),
    bathrooms: num(r.NumberOfBathrooms),
    // SizeStringMeters real vem às vezes 0 ou valores impossíveis (ex.: "9" num apartamento da Leona): só aceita ≥ 15 m².
    areaSqm: (() => { const m = num(r.SizeStringMeters); return m !== null && m >= 15 ? m : null; })(),
    photoUrls: photoList(r),
    agentName: r.IsPrivateLandlord === true ? "Proprietário particular (MyHome)" : str(r.GroupName),
    agentPhone: str(r.GroupPhoneNumber),
    publishedAt: str(r.CreatedOnDate),
    // MyHome "rentals" = imóveis para alugar inteiros (quartos ficam em outra seção do site).
    wholePropertySection: str(r.PropertyClass) === "LettingsToRent",
  };
}

export function parseMyHomeSearch(html: string): MyHomeSearch {
  const st = parseNgState(html);
  const key = st ? Object.keys(st).find((k) => k.startsWith("SEARCH_RESOLVER:")) : undefined;
  const sr = (key ? st![key] : null) as Record<string, unknown> | null;
  if (!sr) return { listings: [], total: null, page: 1, pageSize: 20, localityRecognized: false, seoUrl: null };
  const results = Array.isArray(sr.SearchResults) ? (sr.SearchResults as Record<string, unknown>[]) : [];
  const req = ((sr.Request as Record<string, unknown> | undefined)?.SearchRequest ?? {}) as Record<string, unknown>;
  const loc = Array.isArray(req.LocalityIds) ? req.LocalityIds.length > 0 : false;
  return {
    listings: results.map(myhomeResultToRaw).filter((x): x is RawInput => !!x),
    total: num(sr.ResultCount),
    page: num(sr.Page) ?? 1,
    pageSize: num(sr.PageSize) ?? 20,
    localityRecognized: loc,
    seoUrl: str(sr.SeoUrl),
  };
}

/** Página do anúncio ("brochure"): descrição e características vêm do mesmo ng-state. */
export function parseMyHomeDetail(html: string, raw: RawInput): RawInput {
  const st = parseNgState(html);
  const id = raw.externalId;
  let description: string | null = null;
  const features: string[] = [];
  let photos: string[] = [];
  let lat: number | null = null, lng: number | null = null;
  let furnished: string | null = null, available: string | null = null;
  if (st) {
    const [p] = collectObjects(st, (o) => String(o.PropertyId ?? o.id) === id && (typeof o.Description === "string" || typeof o.BrochureContent === "string"));
    if (p) {
      description = stripTags(str(p.Description) ?? str(p.BrochureContent) ?? "") || null;
      for (const k of ["Features", "PropertyFeatures", "Facilities"]) {
        const arr = p[k];
        if (Array.isArray(arr)) for (const f of arr) { const s = str(f) ?? str((f as Record<string, unknown>)?.Name) ?? str((f as Record<string, unknown>)?.Description); if (s) features.push(s); }
      }
      photos = photoList(p);
      const loc = (p.Location ?? p.BrochureMap ?? p) as Record<string, unknown>;
      lat = num(loc.Latitude ?? loc.latitude ?? p.Latitude);
      lng = num(loc.Longitude ?? loc.longitude ?? p.Longitude);
      if (lat === 0 && lng === 0) { lat = null; lng = null; }
      furnished = str(p.Furnished) ?? str(p.FurnishedString) ?? null;
      available = str(p.AvailableFrom) ?? str(p.AvailableFromDate) ?? null;
    }
  }
  if (!description) description = html.match(/<meta[^>]+(?:name|property)="(?:og:)?description"[^>]+content="([^"]*)"/i)?.[1] ?? null;
  return {
    ...raw,
    description: description ?? raw.description,
    features: [...new Set([...(raw.features ?? []), ...features])],
    photoUrls: photos.length > (raw.photoUrls?.length ?? 0) ? photos : raw.photoUrls,
    lat: raw.lat ?? lat,
    lng: raw.lng ?? lng,
    furnishedText: furnished ?? raw.furnishedText,
    availableFromText: available ?? raw.availableFromText,
  };
}

export function myhomePageUrl(searchUrl: string, page: number) {
  const u = new URL(searchUrl);
  if (page > 0) u.searchParams.set("page", String(page + 1)); else u.searchParams.delete("page");
  return u.toString();
}

export const myhomeConnector: Connector = {
  async discover(ctx: ConnectorContext): Promise<DiscoveryResult> {
    const failures: FetchFail[] = [];
    const methods = new Set<FetchMethod>();
    const byId = new Map<string, RawInput>();
    let pages = 0;
    let complete = ctx.config.searchUrls.length > 0;
    let extractor = "none";
    for (const [i, searchUrl] of ctx.config.searchUrls.entries()) {
      const area = new URL(searchUrl).pathname.split("/").pop();
      let maxPages = ctx.config.maxPages;
      for (let p = 0; p < maxPages; p++) {
        ctx.progress?.(`Buscando ${area} (área ${i + 1}/${ctx.config.searchUrls.length}, página ${p + 1})`);
        const { result, attempts } = await ctx.fetch({ url: myhomePageUrl(searchUrl, p) });
        failures.push(...attempts);
        if (!result.ok) { failures.push(result); if (result.kind !== "not_found") complete = false; break; }
        methods.add(result.method);
        pages++;
        const parsed = parseMyHomeSearch(result.html);
        if (parsed.seoUrl !== null) extractor = "ng-state";
        // Localidade que o site não reconhece: ele devolve a região inteira — registra e pula.
        if (/-to-rent-in-/.test(searchUrl) && !parsed.localityRecognized) {
          failures.push({ ok: false, method: result.method, url: searchUrl, kind: "not_found", message: "MyHome não reconheceu esta localidade na URL" });
          break;
        }
        if (p === 0 && parsed.total !== null) maxPages = Math.min(ctx.config.maxPages, Math.max(1, Math.ceil(parsed.total / parsed.pageSize)));
        let rows = parsed.listings;
        if (ctx.config.requireTargetArea) rows = rows.filter((l) => detectArea(`${l.addressText ?? ""} ${l.url}`) !== null);
        const fresh = rows.filter((l) => !byId.has(l.externalId));
        for (const l of fresh) byId.set(l.externalId, l);
        if (fresh.length) ctx.onBatch?.(fresh);
        if (!parsed.listings.length) break;
        if (p === ctx.config.maxPages - 1 && maxPages === ctx.config.maxPages && (parsed.total ?? 0) > (p + 1) * parsed.pageSize) complete = false;
      }
    }
    return { listings: [...byId.values()], complete, pagesFetched: pages, failures, methodsUsed: [...methods], extractor };
  },

  async enrich(raw, ctx) {
    const { result, attempts } = await ctx.fetch({ url: raw.url });
    if (!result.ok) return { raw: null, failures: [...attempts, result] };
    return { raw: parseMyHomeDetail(result.html, raw), failures: attempts };
  },
};
