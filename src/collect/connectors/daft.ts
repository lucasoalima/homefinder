import { collectObjects, extractLinks, extractNextData, metaContent, num, str, stripTags } from "../extract/structured";
import type { FetchFail, FetchMethod } from "../types";
import type { Connector, ConnectorContext, DiscoveryResult, RawInput } from "./types";
import { parseDaftDetailHtml, parseDaftSearchHtml, totalResults } from "./daft-html";

const BASE = "https://www.daft.ie";
const PAGE_SIZE = 20;

function bestImage(img: unknown): string | null {
  if (!img || typeof img !== "object") return null;
  const o = img as Record<string, unknown>;
  for (const k of ["size1440x960", "size1200x1200", "size720x480", "size600x600", "size400x300"]) if (typeof o[k] === "string") return o[k] as string;
  const any = Object.values(o).find((v) => typeof v === "string" && /^https?:\/\//.test(v));
  return (any as string) ?? null;
}

function images(o: Record<string, unknown>): string[] {
  const media = o.media as { images?: unknown[] } | undefined;
  const list = (media?.images ?? []).map(bestImage).filter((u): u is string => !!u);
  // Unidades de empreendimento (prs.subUnits) trazem só `image` (objeto único) — visto no __NEXT_DATA__ real de 14/11/2026.
  const single = bestImage(o.image);
  if (single && !list.includes(single)) list.unshift(single);
  return list.slice(0, 40);
}

/** Quadro "propertyOverview" do anúncio real: [{ label: "Available From", text: "Immediately" }, …]. */
function overview(o: Record<string, unknown>) {
  const out: Record<string, string> = {};
  const arr = o.propertyOverview;
  if (Array.isArray(arr)) for (const x of arr) { const l = str((x as Record<string, unknown>)?.label); const t = str((x as Record<string, unknown>)?.text); if (l && t) out[l.toLowerCase()] = t; }
  return out;
}

function coords(o: Record<string, unknown>) {
  const c = (o.point as { coordinates?: unknown[] } | undefined)?.coordinates;
  if (Array.isArray(c) && c.length === 2 && typeof c[0] === "number" && typeof c[1] === "number") return { lng: c[0], lat: c[1] };
  return { lat: null, lng: null };
}

const isCard = (o: Record<string, unknown>) =>
  typeof o.seoFriendlyPath === "string" && /^\/(for-rent|share|student-accommodation)/.test(o.seoFriendlyPath as string) && o.id !== undefined && ("price" in o || "title" in o);

/**
 * Converte um card de busca do Daft. Empreendimentos "PRS" trazem vários tipos de unidade (subUnits):
 * cada um vira um registro separado, com o empreendimento como developmentName.
 */
export function daftCardToRaw(o: Record<string, unknown>): RawInput[] {
  const path = o.seoFriendlyPath as string;
  const url = BASE + path;
  const seller = (o.seller ?? {}) as Record<string, unknown>;
  const agentName = str(seller.branch) ?? str(seller.name);
  const agentPhone = str(seller.phone) ?? str(seller.phoneNumber);
  const { lat, lng } = coords(o);
  const published = typeof o.publishDate === "number" ? new Date(o.publishDate).toISOString() : str(o.publishDate);
  const base = {
    sourceKey: "daft",
    url,
    agentName,
    agentPhone,
    lat,
    lng,
    publishedAt: published,
    wholePropertySection: path.startsWith("/for-rent"),
  };
  const subUnits = ((o.prs as { subUnits?: unknown[] } | undefined)?.subUnits ?? []).filter((s): s is Record<string, unknown> => !!s && typeof s === "object");
  if (subUnits.length) {
    return subUnits.map((s, i) => ({
      ...base,
      externalId: `${o.id}-${str(s.id) ?? i}`,
      url: typeof s.seoFriendlyPath === "string" ? BASE + s.seoFriendlyPath : url,
      title: [str(s.numBedrooms), str(s.propertyType), "—", str(o.title)].filter(Boolean).join(" "),
      developmentName: str(o.title),
      addressText: str(o.title),
      priceText: str(s.price),
      bedrooms: num(s.numBedrooms) ?? (/studio/i.test(String(s.propertyType)) ? 0 : null),
      bathrooms: num(s.numBathrooms),
      propertyTypeText: str(s.propertyType),
      photoUrls: images(s).length ? images(s) : images(o),
    }));
  }
  return [{
    ...base,
    externalId: String(o.id),
    title: str(o.title) ?? path,
    addressText: str(o.title),
    priceText: str(o.price),
    bedrooms: num(o.numBedrooms) ?? (/studio/i.test(String(o.propertyType)) ? 0 : null),
    bathrooms: num(o.numBathrooms),
    areaSqm: num((o.floorArea as { value?: unknown } | undefined)?.value),
    propertyTypeText: str(o.propertyType),
    photoUrls: images(o),
  }];
}

export function parseDaftSearch(html: string): { listings: RawInput[]; extractor: string } {
  const data = extractNextData(html);
  if (data) {
    const cards = collectObjects(data, isCard);
    if (cards.length) return { listings: cards.flatMap(daftCardToRaw), extractor: "next-data" };
  }
  // Plano B: estrutura HTML dos cards (validada contra a página real).
  const dom = parseDaftSearchHtml(html);
  if (dom.some((l) => l.priceText)) return { listings: dom, extractor: "html-cards" };
  // Plano C: só os links de anúncios (dados mínimos; o detalhe completa).
  const links = extractLinks(html, BASE).filter((u) => /^https:\/\/www\.daft\.ie\/for-rent\/[^/]+\/\d+$/.test(u));
  return {
    listings: links.map((u) => {
      const [, slug, id] = u.match(/for-rent\/([^/]+)\/(\d+)$/)!;
      return { sourceKey: "daft", externalId: id, url: u, title: slug.replace(/-/g, " "), wholePropertySection: true };
    }),
    extractor: links.length ? "html-links" : "none",
  };
}

const furnishedOf = (v: string | null | undefined) =>
  !v ? null : /^yes/i.test(v) ? "Furnished" : /^no/i.test(v) ? "Unfurnished" : v;

export function parseDaftDetail(html: string, raw: RawInput, finalUrl = raw.url): RawInput {
  const h = parseDaftDetailHtml(html, finalUrl);
  if (h.delisted) return { ...raw, delisted: true };
  const data = extractNextData(html);
  // externalId "4549771-4549770" = empreendimento-unidade; a página da unidade traz listing.id = 4549770.
  const ids = raw.externalId.split("-").reverse();
  let description: string | null = null;
  const features: string[] = [];
  let nextImgs: string[] = [];
  let ov: Record<string, string> = {};
  let eircode: string | null = null;
  let point: { lat: number | null; lng: number | null } = { lat: null, lng: null };
  if (data) {
    const found = collectObjects(data, (o) => ids.includes(String(o.id)) && typeof o.description === "string");
    const listing = found.sort((a, b) => ids.indexOf(String(a.id)) - ids.indexOf(String(b.id)))[0];
    if (listing) {
      ov = overview(listing);
      eircode = str((listing.addressDetails as Record<string, unknown> | undefined)?.postalCode);
      point = coords(listing);
      description = str(listing.description);
      for (const key of ["features", "facilities"]) {
        const arr = listing[key];
        if (Array.isArray(arr)) for (const f of arr) { const s = str(f) ?? str((f as Record<string, unknown>)?.name); if (s) features.push(s); }
      }
      nextImgs = images(listing);
    }
  }
  description ??= h.description ?? metaContent(html, "og:description") ?? null;
  const allFeatures = [...new Set([...(raw.features ?? []), ...features, ...h.features])];
  const text = `${description ?? ""} ${allFeatures.join(" ")}`;
  const avail = text.match(/available\s+(?:from\s+)?((?:\d{1,2}(?:st|nd|rd|th)?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?|immediately|now)/i);
  const photos = nextImgs.length >= (raw.photoUrls?.length ?? 0) && nextImgs.length >= h.photos.length ? nextImgs : h.photos.length > (raw.photoUrls?.length ?? 0) ? h.photos : raw.photoUrls ?? [];
  return {
    ...raw,
    title: raw.addressText || raw.developmentName ? raw.title : h.address ?? raw.title,
    addressText: raw.addressText ?? h.address,
    priceText: raw.priceText ?? h.priceText,
    bedrooms: raw.bedrooms ?? h.bedrooms,
    bathrooms: raw.bathrooms ?? h.bathrooms,
    propertyTypeText: raw.propertyTypeText ?? h.propertyTypeText,
    description: description ?? raw.description ?? (data ? null : stripTags(html).slice(0, 4000)),
    features: allFeatures,
    furnishedText: furnishedOf(ov.furnished ?? h.furnished) ?? raw.furnishedText,
    availableFromText: ov["available from"] ?? h.availableFrom ?? raw.availableFromText ?? (avail ? avail[1] : null),
    leaseText: ov.lease ?? h.lease ?? raw.leaseText,
    eircode: raw.eircode ?? eircode,
    lat: raw.lat ?? point.lat ?? h.lat,
    lng: raw.lng ?? point.lng ?? h.lng,
    photoUrls: photos,
    agentName: raw.agentName ?? h.agentName,
    agentPhone: raw.agentPhone ?? h.agentPhone,
  };
}

/** Total de resultados do __NEXT_DATA__ real (props.pageProps.paging.totalResults). */
export function nextTotal(html: string): number | null {
  const data = extractNextData(html) as { props?: { pageProps?: { paging?: { totalResults?: unknown } } } } | null;
  return num(data?.props?.pageProps?.paging?.totalResults);
}

/** Paginação real do Daft: ?page=2, ?page=3… (verificado na página de Dún Laoghaire em 14/11/2026). */
export function pageUrl(searchUrl: string, page: number) {
  const u = new URL(searchUrl);
  u.searchParams.delete("from");
  u.searchParams.delete("pageSize");
  if (page > 0) u.searchParams.set("page", String(page + 1));
  else u.searchParams.delete("page");
  return u.toString();
}

export const daftConnector: Connector = {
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
        const { result, attempts } = await ctx.fetch({ url: pageUrl(searchUrl, p) });
        failures.push(...attempts);
        // Área inexistente no Daft: registra e segue sem invalidar a busca inteira.
        if (!result.ok) { failures.push(result); if (result.kind !== "not_found") complete = false; break; }
        methods.add(result.method);
        pages++;
        if (p === 0) {
          const total = nextTotal(result.html) ?? totalResults(result.html);
          if (total !== null) maxPages = Math.min(ctx.config.maxPages, Math.max(1, Math.ceil(total / PAGE_SIZE)));
        }
        const parsed = parseDaftSearch(result.html);
        if (parsed.extractor !== "none") extractor = parsed.extractor;
        const fresh = parsed.listings.filter((l) => !byId.has(l.externalId));
        for (const l of fresh) byId.set(l.externalId, l);
        if (fresh.length) ctx.onBatch?.(fresh);
        if (!fresh.length) break;
        if (p === ctx.config.maxPages - 1 && maxPages === ctx.config.maxPages) complete = false; // limite atingido
      }
    }
    return { listings: [...byId.values()], complete, pagesFetched: pages, failures, methodsUsed: [...methods], extractor };
  },

  async enrich(raw, ctx) {
    const { result, attempts } = await ctx.fetch({ url: raw.url });
    if (!result.ok) return { raw: null, failures: [...attempts, result] };
    return { raw: parseDaftDetail(result.html, raw, result.finalUrl), failures: attempts };
  },
};
