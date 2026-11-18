import { describe, expect, it } from "vitest";
import { evaluateEligibility } from "@/domain/eligibility";
import { assessFinancialViability } from "@/domain/financial";
import { emptyFinancialRequirements } from "@/domain/types";

const base = {
  propertyType: "apartment" as const,
  sharedFacilities: false,
  priceMonthly: 1900,
  petPolicy: "not_stated" as const,
  availabilityStatus: "available" as const,
};

describe("evaluateEligibility", () => {
  it("aceita apartamento inteiro abaixo do teto", () => {
    expect(evaluateEligibility(base).eligible).toBe(true);
  });
  it("teto é estritamente menor: €2.200 é excluído, €2.199 não", () => {
    expect(evaluateEligibility({ ...base, priceMonthly: 2200 }).eligible).toBe(false);
    expect(evaluateEligibility({ ...base, priceMonthly: 2199 }).eligible).toBe(true);
  });
  it("exclui quartos, house shares, host families e instalações compartilhadas", () => {
    for (const t of ["room", "house_share", "host_family"] as const)
      expect(evaluateEligibility({ ...base, propertyType: t }).eligible).toBe(false);
    expect(evaluateEligibility({ ...base, sharedFacilities: true }).eligible).toBe(false);
  });
  it("exclui somente pets proibidos (categoria 4)", () => {
    expect(evaluateEligibility({ ...base, petPolicy: "prohibited" }).eligible).toBe(false);
    expect(evaluateEligibility({ ...base, petPolicy: "not_stated" }).eligible).toBe(true);
  });
  it("informação ausente vira aviso, não exclusão", () => {
    const r = evaluateEligibility({ ...base, priceMonthly: null, sharedFacilities: null, propertyType: "unknown", availabilityStatus: "unknown" });
    expect(r.eligible).toBe(true);
    expect(r.warnings.length).toBe(4);
  });
});

describe("assessFinancialViability", () => {
  it("sem dados => a confirmar (economias não bastam)", () => {
    expect(assessFinancialViability(null).viability).toBe("to_confirm");
    expect(assessFinancialViability(emptyFinancialRequirements()).viability).toBe("to_confirm");
  });
  it("fiador confirmado => incompatível", () => {
    const f = emptyFinancialRequirements();
    f.requiresGuarantor = { status: "confirmed", value: true, evidence: "x" };
    expect(assessFinancialViability(f).viability).toBe("incompatible");
  });
  it("compatível só com as três confirmações", () => {
    const f = emptyFinancialRequirements();
    f.requiresIrishEmployment = { status: "confirmed", value: false, evidence: "x" };
    f.requiresGuarantor = { status: "confirmed", value: false, evidence: "x" };
    expect(assessFinancialViability(f).viability).toBe("to_confirm");
    f.acceptsBankStatements = { status: "confirmed", value: true, evidence: "x" };
    expect(assessFinancialViability(f).viability).toBe("compatible");
  });
});
