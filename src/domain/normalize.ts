import { z } from "zod";
import { detectArea } from "./areas";
import { classifyPetPolicy } from "./pets";
import type { PropertyType } from "./types";

/** Saída bruta de um conector (Etapa 2). Tudo opcional exceto o mínimo para rastrear a origem. */
export const RawListingSchema = z.object({
  sourceKey: z.string().min(1),
  externalId: z.string().min(1),
  url: z.string().url(),
  title: z.string().min(1),
  priceText: z.string().nullish(),
  addressText: z.string().nullish(),
  developmentName: z.string().nullish(),
  unit: z.string().nullish(),
  eircode: z.string().nullish(),
  propertyTypeText: z.string().nullish(),
  bedrooms: z.number().int().nonnegative().nullish(),
  bathrooms: z.number().int().nonnegative().nullish(),
  areaSqm: z.number().positive().nullish(),
  furnishedText: z.string().nullish(),
  availableFromText: z.string().nullish(),
  description: z.string().nullish(),
  photoUrls: z.array(z.string().url()).default([]),
  agentName: z.string().nullish(),
  agentPhone: z.string().nullish(),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  features: z.array(z.string()).default([]),
  /** Seção da fonte que garante imóvel inteiro (ex.: Daft "for-rent" ≠ "sharing"). */
  wholePropertySection: z.boolean().nullish(),
  /** A página do anúncio não existe mais (ex.: Daft redireciona para a busca). */
  delisted: z.boolean().nullish(),
  leaseText: z.string().nullish(),
  publishedAt: z.string().nullish(),
});
export type RawListing = z.infer<typeof RawListingSchema>;

export interface ParsedPrice {
  monthly: number | null;
  basis: "month" | "week" | null;
  /** true quando o valor mensal foi convertido de semanal (×52/12). */
  derived: boolean;
}

/** "€1,950 per month", "€450 p/w", "1.950 €/mês", "POA" … */
export function parsePrice(raw: string | null | undefined): ParsedPrice {
  const none: ParsedPrice = { monthly: null, basis: null, derived: false };
  if (!raw) return none;
  const t = raw.toLowerCase();
  if (/\b(poa|price on application|on request)\b/.test(t)) return none;
  const m = t.match(/(\d{1,3}(?:[.,\s]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?!\d)/);
  if (!m) return none;
  const amount = Number(m[1].replace(/[.,\s]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return none;
  const weekly = /(per\s*week|\/\s*w(ee)?k|p\/?w\b|weekly|semana)/.test(t);
  if (weekly) return { monthly: Math.round((amount * 52) / 12), basis: "week", derived: true };
  return { monthly: amount, basis: "month", derived: false };
}

export function normalizePropertyType(raw: string | null | undefined, title = ""): PropertyType {
  const t = `${raw ?? ""} ${title}`.toLowerCase();
  if (/host\s*famil|homestay/.test(t)) return "host_family";
  if (/house\s*share|flat\s*share|shared\s+(house|apartment|flat)|houseshare/.test(t)) return "house_share";
  if (/\b(room|bedroom)\s+(to\s+rent|in\s+a?\s*(shared|house|apartment))|\bdouble room\b|\bsingle room\b|\btwin room\b|\bensuite room\b/.test(t))
    return "room";
  if (/\bstudio\b/.test(t)) return "studio";
  if (/\b(apartment|apt)\b/.test(t)) return "apartment";
  if (/\bflat\b/.test(t)) return "flat";
  if (/\b(house|bungalow|cottage|townhouse|semi-detached|detached|terraced|duplex)\b/.test(t)) return "house";
  return "unknown";
}

/**
 * Oferta de quarto ou preço por pessoa escrita na descrição, mesmo quando o card do portal diz "1 Bed Apartment".
 * Caso real (Daft 6553799, StudentHouse, 14/11/2026): card "1 Bed Apartment", URL "-single-room-…",
 * descrição "High quality first floor single room for €261 per person per week".
 * "double bedroom"/"single bedroom" (cômodos de um apartamento inteiro) NÃO contam.
 */
export function describesRoomOffer(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = text.toLowerCase();
  return /\bper\s+(person|bed|tenant|occupant)\b/.test(t)
    || /\b(single|double|twin|en-?suite)\s+room\s+(for|at|available|to\s+let|to\s+rent|in\s+a)\b/.test(t)
    || /\broom\s+(available|to\s+let|to\s+rent)\s+in\b/.test(t)
    || /\b(co-?living|shared\s+(kitchen|living\s+(room|area)))\b/.test(t);
}

/** Texto do "slug" da URL do anúncio (o Daft escreve "single-room" ali mesmo quando o card diz apartamento). */
export function urlSlugText(url: string): string {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    const slug = parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1]) ? parts[parts.length - 2] : parts[parts.length - 1] ?? "";
    return decodeURIComponent(slug).replace(/[-_]+/g, " ");
  } catch { return ""; }
}

export function parseFurnished(raw: string | null | undefined): boolean | null {
  if (!raw) return null;
  const t = raw.toLowerCase();
  if (/\b(unfurnished|not furnished)\b/.test(t)) return false;
  if (/\bfurnished\b/.test(t)) return true;
  return null;
}

const TRACKING = /^(utm_|fbclid|gclid|ref$|source$)/i;
export function canonicalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = "";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "");
  return u.toString();
}

/** Converte a saída de um conector para o formato persistido (sem gravar). */
export function normalizeRawListing(input: unknown) {
  const raw = RawListingSchema.parse(input);
  const price = parsePrice(raw.priceText);
  const fullText = [raw.title, raw.description, ...raw.features].filter(Boolean).join("\n");
  const pets = classifyPetPolicy(fullText);
  let propertyType = normalizePropertyType(raw.propertyTypeText, `${raw.title} ${urlSlugText(raw.url)}`);
  if (propertyType !== "room" && propertyType !== "house_share" && propertyType !== "host_family" && describesRoomOffer(raw.description)) propertyType = "room";
  return {
    externalId: raw.externalId,
    canonicalUrl: canonicalizeUrl(raw.url),
    title: raw.title.trim(),
    developmentName: raw.developmentName?.trim() || null,
    unit: raw.unit?.trim() || null,
    addressLine: raw.addressText?.trim() || null,
    neighbourhood: detectArea(`${raw.addressText ?? ""} ${raw.title}`),
    eircode: raw.eircode?.toUpperCase().replace(/\s+/g, " ").trim() || null,
    propertyType,
    sharedFacilities:
      propertyType === "room" || propertyType === "house_share" || propertyType === "host_family" ? true
      : raw.wholePropertySection ? false
      : /\bshared (kitchen|bathroom|facilities)\b/i.test(fullText) ? true
      : /\b(self[- ]contained|private (kitchen|bathroom|entrance))\b/i.test(fullText) ? false
      : null,
    lat: raw.lat ?? null,
    lng: raw.lng ?? null,
    availableFrom: raw.availableFromText?.trim() || null,
    availabilityStatus: raw.delisted ? ("removed" as const) : null,
    bedrooms: raw.bedrooms ?? null,
    bathrooms: raw.bathrooms ?? null,
    areaSqm: raw.areaSqm ?? null,
    priceMonthly: price.monthly,
    priceRaw: raw.priceText ?? null,
    furnished: parseFurnished(raw.furnishedText ?? [raw.description, ...raw.features].filter(Boolean).join(" ")),
    petPolicy: pets.policy,
    petEvidence: pets.evidence,
    description: raw.description ?? null,
    publishedAt: raw.publishedAt ?? null,
    photoUrls: raw.photoUrls,
    agentName: raw.agentName?.trim() || null,
    agentPhone: raw.agentPhone?.trim() || null,
  };
}
