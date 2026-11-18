import { FinancialRequirementsSchema, HOUSEHOLD, type FinancialRequirements, type FinancialViability } from "./types";

export function parseFinancialRequirements(raw: unknown): FinancialRequirements | null {
  const parsed = FinancialRequirementsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Viabilidade só vira "compatible" com confirmação explícita de que dá para alugar sem emprego,
 * sem fiador e com extratos. Ter economias NÃO basta por si só. Qualquer exigência confirmada
 * que o casal não cumpre => "incompatible". O resto => "to_confirm".
 */
export function assessFinancialViability(req: FinancialRequirements | null): {
  viability: FinancialViability;
  reasons: string[];
} {
  if (!req) return { viability: "to_confirm", reasons: ["Nenhum requisito financeiro publicado"] };
  const blockers: string[] = [];
  const c = (k: keyof FinancialRequirements) => (req[k].status === "confirmed" ? req[k].value : undefined);

  if (c("requiresIrishEmployment") === true && !HOUSEHOLD.hasIrishJob) blockers.push("Exige emprego na Irlanda");
  if (c("requiresGuarantor") === true && !HOUSEHOLD.hasGuarantor) blockers.push("Exige fiador");
  if (c("acceptsBankStatements") === false) blockers.push("Não aceita extratos no lugar de contracheques");
  if (c("acceptsForeignDocuments") === false) blockers.push("Não aceita documentos brasileiros");
  if (blockers.length) return { viability: "incompatible", reasons: blockers };

  const ok =
    c("requiresIrishEmployment") === false &&
    c("requiresGuarantor") === false &&
    c("acceptsBankStatements") === true;
  if (ok) return { viability: "compatible", reasons: ["Sem emprego, sem fiador e com extratos: confirmado"] };

  const missing = (Object.keys(req) as (keyof FinancialRequirements)[]).filter((k) => req[k].status === "unknown");
  return { viability: "to_confirm", reasons: missing.length ? [`${missing.length} requisito(s) a confirmar`] : [] };
}
