import type { Listing } from "@/db/schema";
import { WHOLE_UNIT_TYPES, type PropertyType } from "./types";

export interface EligibilityResult {
  eligible: boolean;
  /** Motivos de exclusão (fatos confirmados). */
  reasons: string[];
  /** Informações ausentes — não excluem, só sinalizam. */
  warnings: string[];
}

type EligibilityInput = Pick<
  Listing,
  "propertyType" | "sharedFacilities" | "priceMonthly" | "petPolicy" | "availabilityStatus"
>;

/**
 * Regras duras do briefing. Ausência de informação NUNCA exclui: vira aviso.
 * Preço é estritamente menor que o teto (padrão €2.200).
 */
export function evaluateEligibility(l: EligibilityInput, maxPriceExclusive = 2200): EligibilityResult {
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (l.propertyType === "unknown") warnings.push("Tipo de imóvel não informado");
  else if (!WHOLE_UNIT_TYPES.includes(l.propertyType as PropertyType)) reasons.push("Não é imóvel inteiro");

  if (l.sharedFacilities === true) reasons.push("Instalações compartilhadas");
  else if (l.sharedFacilities === null) warnings.push("Cozinha/banheiro privativos não confirmados");

  if (l.priceMonthly === null) warnings.push("Preço não informado");
  else if (l.priceMonthly >= maxPriceExclusive) reasons.push(`Aluguel ≥ €${maxPriceExclusive.toLocaleString("pt-BR")}`);

  if (l.petPolicy === "prohibited") reasons.push("Pets proibidos");

  if (l.availabilityStatus === "let_agreed") reasons.push("Já alugado (let agreed)");
  if (l.availabilityStatus === "removed") reasons.push("Anúncio removido");
  if (l.availabilityStatus === "unknown") warnings.push("Disponibilidade não confirmada");

  return { eligible: reasons.length === 0, reasons, warnings };
}
