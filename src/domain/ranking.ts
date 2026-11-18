import { z } from "zod";
import type { Listing } from "@/db/schema";
import { assessFinancialViability, parseFinancialRequirements } from "./financial";
import { HOUSEHOLD } from "./types";

export const CRITERIA = ["price", "commute", "pets", "type", "availability", "finance", "aesthetics"] as const;
export type Criterion = (typeof CRITERIA)[number];

export const CRITERION_LABEL: Record<Criterion, string> = {
  price: "Preço", commute: "Trajeto até a escola", pets: "Dois gatos", type: "Tipo e tamanho",
  availability: "Disponibilidade em fevereiro", finance: "Condições financeiras", aesthetics: "Aparência (fotos)",
};

export const WeightsSchema = z.object(Object.fromEntries(CRITERIA.map((c) => [c, z.coerce.number().min(0).max(10)])) as Record<Criterion, z.ZodNumber>);
export type Weights = Record<Criterion, number>;
export const DEFAULT_WEIGHTS: Weights = { price: 7, commute: 8, pets: 9, type: 4, availability: 6, finance: 9, aesthetics: 4 };

/** Valor usado quando falta informação: neutro — nem prêmio, nem reprovação. */
export const NEUTRAL = 0.5;

export interface ScorePart { criterion: Criterion; score: number | null; weight: number; reason: string }
export interface Score { total: number; parts: ScorePart[]; known: number; outOf: number }

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const eur = (n: number) => `€${n.toLocaleString("pt-BR")}`;
const DAY = 86_400_000;

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** "20th February 2027", "1 Mar", "2027-02-20", "immediately". Null quando não dá para saber. */
export function parseAvailableFrom(text: string | null, now = new Date()): Date | "now" | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/immediately|now|asap/.test(t)) return "now";
  const iso = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  // Formato do Daft: "Dec 15th, 2026" (mês antes do dia).
  const md = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b,?(?:\s+(\d{4}))?/);
  if (md) {
    const month = MONTHS[md[1]];
    let year = md[3] ? +md[3] : now.getUTCFullYear();
    if (!md[3] && month < now.getUTCMonth()) year++;
    return new Date(Date.UTC(year, month, +md[2]));
  }
  const m = t.match(/(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+(\d{4}))?/);
  if (!m) return null;
  const month = MONTHS[m[2]];
  let year = m[3] ? +m[3] : now.getUTCFullYear();
  if (!m[3] && month < now.getUTCMonth()) year++;
  return new Date(Date.UTC(year, month, m[1] ? +m[1] : 1));
}

export function scoreListing(l: Listing, visualOverall: number | null, w: Weights, maxPrice = 2200, now = new Date()): Score {
  const parts: ScorePart[] = [];
  const add = (criterion: Criterion, score: number | null, reason: string) => parts.push({ criterion, score: score === null ? null : clamp(score), weight: w[criterion], reason });

  // Preço: €1.200 ou menos = 1; no teto = 0.
  if (l.priceMonthly === null) add("price", null, "Preço não informado");
  else add("price", (maxPrice - l.priceMonthly) / (maxPrice - 1200), `${eur(l.priceMonthly)}/mês · ${eur(Math.max(0, maxPrice - l.priceMonthly))} abaixo do teto`);

  // Trajeto: até 15 min = 1; 45 min ou mais = 0. Só com rota calculada.
  if (l.commuteMinutes === null) add("commute", null, "Trajeto não verificado");
  else add("commute", (45 - l.commuteMinutes) / 30, `${l.commuteMinutes} min${l.commuteSummary ? ` (${l.commuteSummary})` : ""}`);

  const pet = { two_cats_allowed: [1, "Dois gatos permitidos no anúncio"], pet_friendly_unconfirmed: [0.75, "Aceita pets — gatos a confirmar"], not_stated: [null, "Anúncio não fala de pets"], prohibited: [0, "Pets proibidos"] } as const;
  add("pets", pet[l.petPolicy][0], pet[l.petPolicy][1]);

  if (l.propertyType === "unknown") add("type", null, "Tipo não informado");
  else if (l.bedrooms === 0 || l.propertyType === "studio") add("type", 0.6, "Studio — mais apertado para dois adultos e dois gatos");
  else if (l.bedrooms === null) add("type", 0.8, "Imóvel inteiro, quartos não informados");
  else add("type", 1, `${l.bedrooms} quarto(s)`);

  const target = new Date(HOUSEHOLD.desiredMoveIn + "T00:00:00Z");
  const avail = parseAvailableFrom(l.availableFrom, now);
  if (l.availabilityStatus === "let_agreed" || l.availabilityStatus === "removed") add("availability", 0, "Não está mais disponível");
  else if (avail === null) add("availability", null, "Data de disponibilidade não informada");
  else if (avail === "now") add("availability", 0.3, "Disponível já — difícil segurar até fevereiro");
  else {
    const diff = Math.round((avail.getTime() - target.getTime()) / DAY);
    add("availability", Math.abs(diff) <= 14 ? 1 : 1 - (Math.abs(diff) - 14) / 60,
      `Disponível em ${avail.toLocaleDateString("pt-BR", { timeZone: "UTC" })} (${diff === 0 ? "na data" : `${Math.abs(diff)} dias ${diff < 0 ? "antes" : "depois"}`})`);
  }

  const fin = assessFinancialViability(parseFinancialRequirements(l.financialRequirements));
  add("finance", fin.viability === "compatible" ? 1 : fin.viability === "incompatible" ? 0 : null, fin.reasons.join("; ") || "Requisitos a confirmar");

  add("aesthetics", visualOverall === null ? null : visualOverall / 10, visualOverall === null ? "Fotos não analisadas" : `Nota visual ${visualOverall.toFixed(1)}/10`);

  const totalW = parts.reduce((s, p) => s + p.weight, 0) || 1;
  const total = Math.round((parts.reduce((s, p) => s + (p.score ?? NEUTRAL) * p.weight, 0) / totalW) * 100);
  return { total, parts, known: parts.filter((p) => p.score !== null && p.weight > 0).length, outOf: parts.filter((p) => p.weight > 0).length };
}
