import { z } from "zod";
import type { Listing } from "@/db/schema";
import { evaluateEligibility } from "./eligibility";
import { scoreListing, DEFAULT_WEIGHTS, type Score, type Weights } from "./ranking";
import { assessFinancialViability, parseFinancialRequirements } from "./financial";
import { PET_POLICIES, PROPERTY_TYPES, WHOLE_UNIT_TYPES, type PetPolicy } from "./types";

const csv = <T extends string>(values: readonly T[]) =>
  z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      const parts = (Array.isArray(v) ? v : v.split(",")).map((s) => s.trim()).filter(Boolean);
      return parts.filter((p): p is T => (values as readonly string[]).includes(p));
    });

const numberParam = z
  .union([z.string(), z.number()])
  .optional()
  .transform((v) => {
    if (v === undefined || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
  });

const DEFAULT_PETS: PetPolicy[] = ["two_cats_allowed", "pet_friendly_unconfirmed", "not_stated"];

export const FiltersSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  maxPrice: numberParam.transform((v) => v ?? 2200),
  pets: csv(PET_POLICIES).transform((v) => (v && v.length ? v : DEFAULT_PETS)),
  types: csv(PROPERTY_TYPES).transform((v) => (v && v.length ? v : [...WHOLE_UNIT_TYPES])),
  area: z.string().trim().max(60).optional().default(""),
  finance: z.enum(["all", "not_incompatible", "compatible"]).catch("not_incompatible").default("not_incompatible"),
  maxCommute: numberParam,
  furnished: z.enum(["any", "yes"]).catch("any").default("any"),
  view: z.enum(["active", "favorites", "discarded"]).catch("active").default("active"),
  sort: z.enum(["best_match", "newest", "price_asc", "price_desc", "commute", "visual"]).catch("best_match").default("best_match"),
  display: z.enum(["list", "map"]).catch("list").default("list"),
  showExcluded: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => v === true || v === "1" || v === "true"),
});
export type Filters = z.infer<typeof FiltersSchema>;

export function parseFilters(params: Record<string, string | string[] | undefined>): Filters {
  // Campos inválidos caem para o padrão em vez de quebrar a página.
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));
  const result = FiltersSchema.safeParse(clean);
  return result.success ? result.data : FiltersSchema.parse({});
}

export interface FilteredListing {
  listing: Listing;
  score?: Score;
  visual?: number | null;
  eligibility: ReturnType<typeof evaluateEligibility>;
  finance: ReturnType<typeof assessFinancialViability>;
}

function matchesText(l: Listing, q: string) {
  if (!q) return true;
  const hay = [l.title, l.developmentName, l.addressLine, l.neighbourhood, l.eircode, l.description]
    .filter(Boolean)
    .join(" ")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  const needle = q.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  return needle.split(/\s+/).every((w) => hay.includes(w));
}

export interface FilterResult {
  matches: FilteredListing[];
  /** Imóveis barrados pelas regras duras — só preenchido com showExcluded. */
  excluded: FilteredListing[];
}

export function applyFilters(all: Listing[], f: Filters, opts: { weights?: Weights; visual?: Map<number, number | null> } = {}): FilterResult {
  const matches: FilteredListing[] = [];
  const excluded: FilteredListing[] = [];
  for (const l of all) {
    if (l.duplicateOfId) continue; // mesmo imóvel já listado por outra fonte
    if (f.view === "active" && l.userStatus === "discarded") continue;
    if (f.view === "favorites" && l.userStatus !== "favorite") continue;
    if (f.view === "discarded" && l.userStatus !== "discarded") continue;
    if (f.area && (l.neighbourhood ?? "").toLowerCase() !== f.area.toLowerCase()) continue;
    if (!matchesText(l, f.q)) continue;

    const eligibility = evaluateEligibility(l, f.maxPrice);
    const finance = assessFinancialViability(parseFinancialRequirements(l.financialRequirements));
    const visual = opts.visual?.get(l.id) ?? null;
    const item: FilteredListing = { listing: l, eligibility, finance, visual, score: scoreListing(l, visual, opts.weights ?? DEFAULT_WEIGHTS, f.maxPrice) };

    if (!eligibility.eligible) {
      if (f.showExcluded) excluded.push(item);
      continue;
    }
    if (l.propertyType !== "unknown" && !f.types.includes(l.propertyType)) continue;
    if (!f.pets.includes(l.petPolicy)) continue;
    if (f.furnished === "yes" && l.furnished !== true) continue;
    // Deslocamento: sem rota verificada => mantém (com aviso na UI). Nunca estimamos.
    if (f.maxCommute && l.commuteMinutes !== null && l.commuteMinutes > f.maxCommute) continue;
    if (f.finance === "not_incompatible" && finance.viability === "incompatible") continue;
    if (f.finance === "compatible" && finance.viability !== "compatible") continue;
    matches.push(item);
  }

  const price = (x: FilteredListing) => x.listing.priceMonthly ?? Number.POSITIVE_INFINITY;
  matches.sort((a, b) => {
    if (f.sort === "price_asc") return price(a) - price(b);
    if (f.sort === "price_desc") return (b.listing.priceMonthly ?? -1) - (a.listing.priceMonthly ?? -1);
    if (f.sort === "best_match") return (b.score?.total ?? 0) - (a.score?.total ?? 0) || (b.score?.known ?? 0) - (a.score?.known ?? 0);
    if (f.sort === "visual") return (b.visual ?? -1) - (a.visual ?? -1);
    if (f.sort === "commute") return (a.listing.commuteMinutes ?? Number.POSITIVE_INFINITY) - (b.listing.commuteMinutes ?? Number.POSITIVE_INFINITY);
    return b.listing.firstSeenAt.localeCompare(a.listing.firstSeenAt) || b.listing.id - a.listing.id;
  });
  return { matches, excluded };
}

/** Serializa filtros de volta para query string (apenas o que difere do padrão). */
export function filtersToQuery(f: Partial<Filters>): string {
  const d = FiltersSchema.parse({});
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    const def = (d as Record<string, unknown>)[k];
    if (v === undefined || JSON.stringify(v) === JSON.stringify(def)) continue;
    p.set(k, Array.isArray(v) ? v.join(",") : String(v === true ? "1" : v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}
