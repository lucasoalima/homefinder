import { detectArea } from "@/domain/areas";
import { collectObjects, extractJsonLd, extractLinks, extractNextData, metaContent, num, str, stripTags } from "../extract/structured";
import type { FetchFail, FetchMethod } from "../types";
import type { Connector, ConnectorContext, DiscoveryResult, RawInput } from "./types";

const RESIDENCE = /^(Apartment|House|SingleFamilyResidence|Residence|Accommodation|Room|Place|Product|Offer|RealEstateListing|LodgingBusiness)$/;

function typesOf(o: Record<string, unknown>): string[] {
  const t = o["@type"];
  return Array.isArray(t) ? t.map(String) : t ? [String(t)] : [];
}

function priceFromOffer(o: Record<string, unknown>): string | null {
  const offers = (Array.isArray(o.offers) ? o.offers[0] : o.offers) as Record<string, unknown> | undefined;
  const p = str(offers?.price) ?? str(o.price);
  if (!p) return null;
  const unit = str((offers?.priceSpecification as Record<string, unknown> | undefined)?.unitText) ?? "";
  return `€${p} ${/week/i.test(unit) ? "per week" : "per month"}`;
}

function addressOf(o: Record<string, unknown>): string | null {
  const a = o.address as Record<string, unknown> | string | undefined;
  if (typeof a === "string") return a;
  if (!a) return null;
  return [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode].map(str).filter(Boolean).join(", ") || null;
}

function idFromUrl(u: string) {
  const m = u.match(/(\d{4,})(?:[/?#]|$)/);
  return m ? m[1] : new URL(u).pathname.replace(/\/+$/, "");
}

/** JSON-LD (schema.org) — padrão usado por muitos portais e imobiliárias. */
export function fromJsonLd(html: string, sourceKey: string, baseUrl: string): RawInput[] {
  const nodes = extractJsonLd(html);
  const items: Record<string, unknown>[] = [];
  for (const n of nodes) {
    if (!n || typeof n !== "object") continue;
    const o = n as Record<string, unknown>;
    if (typesOf(o).includes("ItemList") && Array.isArray(o.itemListElement)) {
      for (const el of o.itemListElement) {
        const it = ((el as Record<string, unknown>)?.item ?? el) as Record<string, unknown>;
        if (it && typeof it === "object") items.push(it);
      }
    } else if (typesOf(o).some((t) => RESIDENCE.test(t))) items.push(o);
  }
  return items
    .map((o): RawInput | null => {
      const url = str(o.url) ?? str(o["@id"]);
      const title = str(o.name);
      if (!url || !title) return null;
      const abs = new URL(url, baseUrl).toString();
      const imgs = (Array.isArray(o.image) ? o.image : o.image ? [o.image] : [])
        .map((i) => (typeof i === "string" ? i : str((i as Record<string, unknown>)?.url)))
        .filter((u): u is string => !!u && /^https?:/.test(u));
      return {
        sourceKey, externalId: idFromUrl(abs), url: abs, title,
        priceText: priceFromOffer(o), addressText: addressOf(o),
        bedrooms: num(o.numberOfRooms ?? o.numberOfBedrooms), bathrooms: num(o.numberOfBathroomsTotal),
        description: str(o.description), propertyTypeText: typesOf(o).join(" ") + " " + title, photoUrls: imgs,
      };
    })
    .filter((x): x is RawInput => !!x);
}

/** __NEXT_DATA__ de qualquer site Next.js: objetos com URL + preço. */
export function fromNextData(html: string, sourceKey: string, baseUrl: string, pattern?: RegExp): RawInput[] {
  const data = extractNextData(html);
  if (!data) return [];
  const urlKey = (o: Record<string, unknown>) => str(o.url) ?? str(o.href) ?? str(o.permalink) ?? str(o.seoUrl) ?? str(o.slug);
  const objs = collectObjects(data, (o) => !!urlKey(o) && ["price", "rent", "monthlyRent", "priceMonthly", "monthlyPrice"].some((k) => k in o) && ("title" in o || "name" in o || "address" in o));
  return objs
    .map((o): RawInput | null => {
      try {
        const abs = new URL(urlKey(o)!, baseUrl).toString();
        if (pattern && !pattern.test(abs)) return null;
        const price = o.price ?? o.rent ?? o.monthlyRent ?? o.priceMonthly ?? o.monthlyPrice;
        const priceText = typeof price === "object" && price ? str((price as Record<string, unknown>).amount ?? (price as Record<string, unknown>).value) : str(price);
        return {
          sourceKey, externalId: str(o.id) ?? idFromUrl(abs), url: abs,
          title: str(o.title) ?? str(o.name) ?? abs,
          priceText: priceText && /^\d/.test(priceText) ? `€${priceText}` : priceText,
          addressText: typeof o.address === "string" ? o.address : addressOf(o),
          bedrooms: num(o.bedrooms ?? o.numBedrooms ?? o.beds), bathrooms: num(o.bathrooms ?? o.numBathrooms),
          propertyTypeText: str(o.propertyType) ?? str(o.type),
        };
      } catch { return null; }
    })
    .filter((x): x is RawInput => !!x);
}

export const LISTINGS_SCHEMA = {
  type: "object",
  properties: {
    listings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          url: { type: "string" }, title: { type: "string" }, price: { type: "string" }, address: { type: "string" },
          bedrooms: { type: "number" }, bathrooms: { type: "number" }, propertyType: { type: "string" },
          imageUrl: { type: "string" },
        },
        required: ["url", "title"],
      },
    },
  },
};
const LISTINGS_PROMPT =
  "Extract every rental property listing shown on this page. Use the exact link to each listing's own page, the price exactly as written (with currency and period), and the address as written. Do not invent values; omit fields that are not shown.";

function fromLlm(extracted: unknown, sourceKey: string, baseUrl: string): RawInput[] {
  const arr = (extracted as { listings?: unknown[] } | undefined)?.listings ?? [];
  return arr
    .map((x): RawInput | null => {
      const o = x as Record<string, unknown>;
      const url = str(o.url);
      if (!url) return null;
      try {
        const abs = new URL(url, baseUrl).toString();
        return {
          sourceKey, externalId: idFromUrl(abs), url: abs, title: str(o.title) ?? abs, priceText: str(o.price),
          addressText: str(o.address), bedrooms: num(o.bedrooms), bathrooms: num(o.bathrooms),
          propertyTypeText: str(o.propertyType), photoUrls: str(o.imageUrl)?.startsWith("http") ? [str(o.imageUrl)!] : [],
        };
      } catch { return null; }
    })
    .filter((x): x is RawInput => !!x);
}

/**
 * Conector genérico configurável: serve portais e imobiliárias sem código específico.
 * Ordem de extração (da mais barata para a mais cara): JSON-LD → __NEXT_DATA__ → links por padrão → LLM (Firecrawl).
 */
export const genericConnector: Connector = {
  async discover(ctx: ConnectorContext): Promise<DiscoveryResult> {
    const { config } = ctx;
    const failures: FetchFail[] = [];
    const methods = new Set<FetchMethod>();
    const out = new Map<string, RawInput>();
    const pattern = config.listingUrlPattern ? new RegExp(config.listingUrlPattern) : undefined;
    let pages = 0;
    let complete = config.searchUrls.length > 0;
    let extractor = "none";

    for (const searchUrl of config.searchUrls) {
      const { result, attempts } = await ctx.fetch({ url: searchUrl });
      failures.push(...attempts);
      if (!result.ok) { failures.push(result); complete = false; continue; }
      methods.add(result.method);
      pages++;
      let found = fromJsonLd(result.html, config.key, result.finalUrl);
      if (found.length) extractor = "json-ld";
      if (!found.length) { found = fromNextData(result.html, config.key, result.finalUrl, pattern); if (found.length) extractor = "next-data"; }
      if (!found.length && pattern) {
        found = extractLinks(result.html, result.finalUrl)
          .filter((u) => pattern.test(u))
          .map((u) => ({ sourceKey: config.key, externalId: idFromUrl(u), url: u, title: decodeURIComponent(new URL(u).pathname.split("/").filter(Boolean).pop() ?? u).replace(/[-_]/g, " ") }));
        if (found.length) extractor = "html-links";
      }
      if (!found.length && ctx.canUse("firecrawl")) {
        const llm = await ctx.fetchWith("firecrawl", { url: searchUrl, extract: { schema: LISTINGS_SCHEMA, prompt: LISTINGS_PROMPT } });
        if (llm.ok) { methods.add("firecrawl"); found = fromLlm(llm.extracted, config.key, llm.finalUrl); if (found.length) extractor = "firecrawl-llm"; }
        else failures.push(llm);
      }
      if (config.requireTargetArea) found = found.filter((l) => detectArea(`${l.addressText ?? ""} ${l.title} ${l.url}`) !== null);
      for (const l of found) out.set(l.externalId, l);
    }
    return { listings: [...out.values()], complete: complete && extractor !== "none", pagesFetched: pages, failures, methodsUsed: [...methods], extractor };
  },

  async enrich(raw, ctx) {
    const { result, attempts } = await ctx.fetch({ url: raw.url });
    if (!result.ok) return { raw: null, failures: [...attempts, result] };
    const [ld] = fromJsonLd(result.html, raw.sourceKey, result.finalUrl);
    const text = stripTags(result.html);
    return {
      raw: {
        ...raw,
        title: raw.title !== raw.url ? raw.title : ld?.title ?? metaContent(result.html, "og:title") ?? raw.title,
        priceText: raw.priceText ?? ld?.priceText ?? (text.match(/€\s?\d[\d,.]*\s*(?:per\s+(?:month|week)|pcm|p\/m|\/month|monthly)/i)?.[0] ?? null),
        addressText: raw.addressText ?? ld?.addressText ?? null,
        description: ld?.description ?? metaContent(result.html, "og:description") ?? text.slice(0, 4000),
        photoUrls: raw.photoUrls?.length ? raw.photoUrls : ld?.photoUrls?.length ? ld.photoUrls : [metaContent(result.html, "og:image")].filter((u): u is string => !!u && /^https?:/.test(u)),
        bedrooms: raw.bedrooms ?? ld?.bedrooms ?? null,
      },
      failures: attempts,
    };
  },
};
