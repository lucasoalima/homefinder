import { parse, type HTMLElement } from "node-html-parser";
import type { RawInput } from "./types";

/**
 * Extratores do Daft baseados no HTML renderizado, escritos a partir das páginas reais
 * observadas em 14/11/2026:
 *  - busca: cada card é um <li> com links /for-rent/<slug>/<id>; empreendimentos têm um link
 *    principal (sem preço) + um link por tipo de unidade ("Rent €2,150 per month 1 Bed1 BathApartment");
 *  - detalhe: h1 = endereço, "€X per month", quadro "Available From:… Furnished:… Lease:…",
 *    seções "Description" e "Standard features", link do Google Maps com lat,lng,
 *    fotos em media.daft.ie e "Daft ID".
 * Não dependem de nomes de classes CSS (que mudam a cada deploy).
 */

export const BASE = "https://www.daft.ie";
export const LISTING_RE = /^https:\/\/www\.daft\.ie\/for-rent\/[^/?#]+\/(\d+)\/?$/;

const clean = (s: string) => s.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const abs = (href: string) => { try { return new URL(href, BASE).toString().replace(/\/$/, ""); } catch { return ""; } };

const LOCALITY = /(?:Co\.?\s*Dublin|Dublin\s*\d{1,2}[wW]?|Co\.?\s*Wicklow|Co\.?\s*Kildare|Co\.?\s*Meath)/;

/** Decodifica as URLs de imagem do Daft (JSON em base64 no caminho) para saber tamanho e tipo. */
export function decodeDaftMedia(url: string): { key?: string; fit?: string; width?: number; height?: number } | null {
  const m = url.match(/^https:\/\/media\.daft\.ie\/([^?]+)/);
  if (!m) return null;
  try {
    const j = JSON.parse(Buffer.from(m[1], "base64").toString("utf8")) as { key?: string; edits?: { resize?: { fit?: string; width?: number; height?: number } } };
    return { key: j.key, ...j.edits?.resize };
  } catch { return null; }
}

/** Foto do imóvel (não logo do anunciante nem avatar): resize "cover" com largura ≥ 300. */
export function isListingPhoto(url: string) {
  const d = decodeDaftMedia(url);
  return !!d && d.fit === "cover" && (d.width ?? 0) >= 300;
}

function imgUrls(el: HTMLElement): string[] {
  const out: string[] = [];
  for (const img of el.querySelectorAll("img, source")) {
    for (const attr of ["src", "data-src", "srcset", "data-srcset"]) {
      const v = img.getAttribute(attr);
      if (!v) continue;
      for (const part of v.split(",")) {
        const u = part.trim().split(/\s+/)[0];
        if (u.startsWith("https://media.daft.ie/")) out.push(u);
        // Imagens servidas via /_next/image?url=<media.daft.ie…>
        const inner = u.match(/[?&]url=([^&]+)/);
        if (inner) { const d = decodeURIComponent(inner[1]); if (d.startsWith("https://media.daft.ie/")) out.push(d); }
      }
    }
  }
  return out;
}

/** Fotos únicas pela chave do arquivo, preferindo a versão maior. */
export function uniquePhotos(urls: string[]): string[] {
  const best = new Map<string, { url: string; w: number }>();
  for (const u of urls) {
    if (!isListingPhoto(u)) continue;
    const d = decodeDaftMedia(u)!;
    const k = d.key ?? u;
    const w = d.width ?? 0;
    if (!best.has(k) || best.get(k)!.w < w) best.set(k, { url: u, w });
  }
  return [...best.values()].map((x) => x.url);
}

/**
 * Endereço do card: o Daft repete o endereço no texto do card (cabeçalho + corpo). Pega o maior
 * trecho que termina numa localidade (", Co. Dublin") e reaparece depois — isso descarta
 * o nome do anunciante que vem antes. Sem repetição, corta até "Negotiator Image"/"Logo".
 */
export function cardAddress(text: string): string | null {
  const t = clean(text.replace(/^.*Negotiator Image/i, "").replace(/^Logo\s+/i, ""));
  const m = LOCALITY.exec(t);
  if (!m) return null;
  const end = m.index + m[0].length;
  const head = t.slice(0, end);
  const words = head.split(" ");
  for (let i = 0; i < words.length; i++) {
    const suffix = words.slice(i).join(" ");
    if (!suffix.includes(",")) break;
    if (t.indexOf(suffix, end) >= 0) return suffix.replace(/^[,\s]+/, "");
  }
  return head;
}

export function cardFacts(text: string) {
  const t = clean(text);
  const price = t.match(/(?:From\s+)?€\s?[\d,]+(?:\.\d{2})?\s*per\s*(?:month|week)/i)?.[0] ?? null;
  const beds = t.match(/(\d+)\s*Bed/i);
  const baths = t.match(/(\d+)\s*Bath/i);
  const afterBath = t.slice((baths?.index ?? beds?.index ?? 0));
  const type = afterBath.match(/(Studio|Apartment|Penthouse|Duplex|Flat|House|Bungalow|Townhouse|Terrace|Semi-D|Detached|Property)/i)?.[1]
    ?? t.match(/\b(Studio)\b/i)?.[1] ?? null;
  return {
    priceText: price,
    bedrooms: beds ? Number(beds[1]) : type && /studio/i.test(type) ? 0 : null,
    bathrooms: baths ? Number(baths[1]) : null,
    propertyTypeText: type,
  };
}

function idOf(url: string) { return url.match(LISTING_RE)?.[1] ?? null; }

/** Busca: cards → anúncios. Empreendimentos viram um registro por tipo de unidade. */
export function parseDaftSearchHtml(html: string): RawInput[] {
  const root = parse(html);
  root.querySelectorAll("script, style, noscript").forEach((n) => n.remove());
  const anchors = root.querySelectorAll("a[href]").filter((a) => LISTING_RE.test(abs(a.getAttribute("href") ?? "")));
  // Agrupa os links pelo <li> do card (links de "imóveis parecidos" ficam fora de cards da lista principal).
  const groups = new Map<HTMLElement, HTMLElement[]>();
  for (const a of anchors) {
    let p: HTMLElement | null = a.parentNode as HTMLElement | null;
    while (p && p.tagName && p.tagName !== "LI") p = p.parentNode as HTMLElement | null;
    const key = p && p.tagName === "LI" ? p : a;
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  const out = new Map<string, RawInput>();
  for (const [card, links] of groups) {
    const parsed = links.map((a) => {
      const url = abs(a.getAttribute("href")!);
      const text = clean(a.structuredText.replace(/\n/g, " "));
      return { url, id: idOf(url)!, text, facts: cardFacts(text), photos: uniquePhotos(imgUrls(a)) };
    });
    const cardPhotos = uniquePhotos(imgUrls(card));
    const head = parsed[0];
    const units = parsed.slice(1).filter((x) => x.facts.priceText);
    if (units.length && !head.facts.priceText) {
      const address = cardAddress(head.text);
      const development = address?.split(",")[0]?.trim() ?? null;
      for (const u of units) {
        out.set(u.id, {
          sourceKey: "daft", externalId: u.id, url: u.url,
          title: [u.facts.bedrooms === 0 ? "Studio" : u.facts.bedrooms ? `${u.facts.bedrooms} Bed` : null, u.facts.propertyTypeText && !/studio/i.test(u.facts.propertyTypeText) ? u.facts.propertyTypeText : null, "—", address ?? development].filter(Boolean).join(" "),
          developmentName: development, addressText: address, ...u.facts,
          photoUrls: u.photos.length ? u.photos : cardPhotos.slice(0, 1), wholePropertySection: true,
        });
      }
      continue;
    }
    for (const x of parsed) {
      if (out.has(x.id)) continue;
      const address = cardAddress(x.text);
      out.set(x.id, {
        sourceKey: "daft", externalId: x.id, url: x.url,
        title: address ?? decodeURIComponent(x.url.split("/").slice(-2)[0]).replace(/-/g, " "),
        addressText: address, ...x.facts,
        photoUrls: x.photos.length ? x.photos : parsed.length === 1 ? cardPhotos.slice(0, 1) : [], wholePropertySection: true,
      });
    }
  }
  return [...out.values()];
}

/** Total de resultados ("1 - 20 of 39 total results") para saber quando parar de paginar. */
export function totalResults(html: string): number | null {
  const m = clean(parse(html).text).match(/of\s+([\d,]+)\s+total results/i) ?? html.match(/([\d,]+)\s+Propert(?:y|ies)\s+to\s+Rent/i);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

export interface DaftDetail {
  delisted: boolean;
  address: string | null;
  priceText: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  propertyTypeText: string | null;
  availableFrom: string | null;
  furnished: string | null;
  lease: string | null;
  description: string | null;
  features: string[];
  lat: number | null;
  lng: number | null;
  photos: string[];
  agentName: string | null;
  agentPhone: string | null;
  daftId: string | null;
  listedOn: string | null;
}

const SECTION_END = /^(Standard features|Property Facilities|Facilities|The local area|Local schools|BER Details|Ad performance|Properties similar|Statistics|Similar properties|Daft ID)/i;

export function parseDaftDetailHtml(html: string, finalUrl: string): DaftDetail {
  const root = parse(html);
  const meta = (p: string) => root.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.getAttribute("content") ?? null;
  const canonical = root.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? meta("og:url") ?? finalUrl;
  const delisted = !/\/for-rent\/[^/]+\/\d+/.test(new URL(finalUrl).pathname) || !/\/for-rent\/[^/]+\/\d+/.test(canonical);
  const allImgs = [...imgUrls(root), meta("og:image") ?? ""].filter(Boolean);
  const tel = root.querySelector('a[href^="tel:"]')?.getAttribute("href")?.replace(/^tel:/, "").trim() ?? null;
  const mapLink = html.match(/(?:[?&;])(?:q|viewpoint)=(-?\d{1,2}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/);
  root.querySelectorAll("script, style, noscript").forEach((n) => n.remove());
  const lines = root.structuredText.split("\n").map(clean).filter(Boolean);
  const desc = meta("og:description") ?? meta("description") ?? "";
  const h1 = clean(root.querySelector("h1")?.text ?? "") || (meta("og:title") ?? "").replace(/\s+is for rent on Daft\.ie$/i, "") || null;

  const kv = (label: RegExp) => {
    for (const l of lines) { const m = l.match(new RegExp(`^${label.source}\\s*:\\s*(.+)$`, "i")); if (m) return m[1].trim(); }
    return null;
  };
  const section = (start: RegExp) => {
    const i = lines.findIndex((l) => start.test(l));
    if (i < 0) return [];
    const out: string[] = [];
    for (const l of lines.slice(i + 1)) { if (SECTION_END.test(l) || /^About /i.test(l) && out.length) break; out.push(l); }
    return out;
  };
  const descLines = section(/^Description$/i);
  const features = section(/^(Standard features|Property Facilities|Facilities)$/i).filter((l) => l.length < 60);
  const metaBeds = desc.match(/a\s+(\d+)\s+Bed\s+(\w+)/i);
  const firstPrice = lines.find((l) => /^(From\s+)?€\s?[\d,]+.*per\s*(month|week)/i.test(l)) ?? desc.match(/€\s?[\d,]+\s*per\s*(?:month|week)/i)?.[0] ?? null;
  const summary = lines.find((l) => /\d+\s*Bed|\bStudio\b/i.test(l) && l.length < 60) ?? "";
  const f = cardFacts(summary);
  const doubles = Number(kv(/Double Bedroom/) ?? 0), singles = Number(kv(/Single Bedroom/) ?? 0);

  return {
    delisted,
    address: h1,
    priceText: firstPrice,
    bedrooms: f.bedrooms ?? (doubles + singles || null) ?? (metaBeds ? Number(metaBeds[1]) : null),
    bathrooms: f.bathrooms ?? (kv(/Bathroom/) ? Number(kv(/Bathroom/)) : null),
    propertyTypeText: f.propertyTypeText ?? metaBeds?.[2] ?? (/\bstudio\b/i.test(desc) ? "Studio" : null),
    availableFrom: kv(/Available From/),
    furnished: kv(/Furnished/),
    lease: kv(/Lease/),
    description: descLines.join("\n") || null,
    features,
    lat: mapLink ? Number(mapLink[1]) : null,
    lng: mapLink ? Number(mapLink[2]) : null,
    photos: uniquePhotos(allImgs),
    agentName: desc.match(/for rent by (.+?) on Daft\.ie/i)?.[1]?.trim() ?? null,
    agentPhone: tel,
    daftId: lines.join(" ").match(/Daft ID:\s*(\d+)/)?.[1] ?? null,
    listedOn: lines.join(" ").match(/Date listed\s*(\d{2}\/\d{2}\/\d{4})/)?.[1] ?? null,
  };
}
