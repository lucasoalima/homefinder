import { z } from "zod";

export const PET_POLICIES = ["two_cats_allowed", "pet_friendly_unconfirmed", "not_stated", "prohibited"] as const;
export type PetPolicy = (typeof PET_POLICIES)[number];

export const PET_LABELS: Record<PetPolicy, string> = {
  two_cats_allowed: "Dois gatos permitidos",
  pet_friendly_unconfirmed: "Aceita pets — confirmar gatos",
  not_stated: "Pets não informado",
  prohibited: "Pets proibidos",
};

export const PROPERTY_TYPES = ["apartment", "studio", "house", "flat", "room", "house_share", "host_family", "unknown"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
/** Tipos de moradia inteira que o casal aceita. */
export const WHOLE_UNIT_TYPES: PropertyType[] = ["apartment", "studio", "house", "flat"];

export const PROPERTY_LABELS: Record<PropertyType, string> = {
  apartment: "Apartamento",
  studio: "Studio",
  house: "Casa",
  flat: "Flat",
  room: "Quarto",
  house_share: "House share",
  host_family: "Host family",
  unknown: "Tipo não informado",
};

/** Um requisito financeiro só é "confirmed" quando há evidência (anúncio ou resposta da imobiliária). */
const requirement = z.object({
  status: z.enum(["confirmed", "unknown"]),
  value: z.union([z.boolean(), z.number(), z.string()]).nullable(),
  evidence: z.string().nullable(),
});
export type Requirement = z.infer<typeof requirement>;

export const FinancialRequirementsSchema = z.object({
  requiresIrishEmployment: requirement,
  acceptsBankStatements: requirement,
  minMonthlyIncome: requirement,
  requiresGuarantor: requirement,
  acceptsForeignDocuments: requirement,
  ppsOrIrpAtApplication: requirement,
});
export type FinancialRequirements = z.infer<typeof FinancialRequirementsSchema>;

export const UNKNOWN_REQ: Requirement = { status: "unknown", value: null, evidence: null };
export function emptyFinancialRequirements(): FinancialRequirements {
  return {
    requiresIrishEmployment: UNKNOWN_REQ,
    acceptsBankStatements: UNKNOWN_REQ,
    minMonthlyIncome: UNKNOWN_REQ,
    requiresGuarantor: UNKNOWN_REQ,
    acceptsForeignDocuments: UNKNOWN_REQ,
    ppsOrIrpAtApplication: UNKNOWN_REQ,
  };
}

export const FINANCIAL_LABELS: Record<keyof FinancialRequirements, string> = {
  requiresIrishEmployment: "Exige emprego na Irlanda",
  acceptsBankStatements: "Aceita extratos/economias no lugar de contracheque",
  minMonthlyIncome: "Renda mínima mensal",
  requiresGuarantor: "Exige fiador",
  acceptsForeignDocuments: "Aceita documentos brasileiros",
  ppsOrIrpAtApplication: "PPS/IRP exigidos na candidatura",
};

/** Perfil do casal — usado para avaliar viabilidade financeira. */
export const HOUSEHOLD = {
  adults: 2,
  cats: 2,
  hasIrishJob: false,
  hasGuarantor: false,
  arrivalDate: "2027-02-13",
  desiredMoveIn: "2027-02-22",
  school: {
    name: "English Path Dublin",
    // Endereço conferido no site oficial (englishpath.com). Há dois Eircodes publicados
    // (A96 H5X6 e A96 E8NV) — a geocodificação da Etapa 3 deve validar qual é o correto.
    address: "1 Clarinda Park North, Dún Laoghaire, Co. Dublin",
  },
} as const;

export type FinancialViability = "compatible" | "to_confirm" | "incompatible";
