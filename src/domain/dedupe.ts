export interface DedupeCandidate {
  canonicalUrl: string | null;
  developmentName: string | null;
  unit: string | null;
  addressLine: string | null;
  eircode: string | null;
  propertyType: string;
  bedrooms: number | null;
  priceMonthly: number | null;
}

export type DedupeVerdict = { verdict: "same" | "possible" | "different"; reason: string };

const norm = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\b(apartment|apt|unit|no\.?|number|flat)\b/g, " ")
    .replace(/\b(co\.?\s*dublin|dublin|ireland)\b/g, " ")
    .replace(/\broad\b/g, "rd")
    .replace(/\bstreet\b/g, "st")
    .replace(/\bavenue\b/g, "ave")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const normEircode = (e: string | null) => (e ? e.toUpperCase().replace(/\s+/g, "") : null);

function priceClose(a: number | null, b: number | null, tol: number) {
  if (a === null || b === null) return true; // sem preço não diferencia
  return Math.abs(a - b) / Math.max(a, b) <= tol;
}

/**
 * Regras conservadoras:
 *  - URL canônica igual => mesmo anúncio.
 *  - Unidades conhecidas e diferentes => NUNCA mesclar.
 *  - Eircode igual (identifica o imóvel) ou endereço+unidade iguais => mesmo imóvel.
 *  - Mesmo empreendimento/endereço sem unidade conhecida => "possible" (revisão manual).
 */
export function compareListings(a: DedupeCandidate, b: DedupeCandidate): DedupeVerdict {
  if (a.canonicalUrl && a.canonicalUrl === b.canonicalUrl) return { verdict: "same", reason: "Mesma URL canônica" };

  const ua = norm(a.unit), ub = norm(b.unit);
  if (ua && ub && ua !== ub) return { verdict: "different", reason: "Unidades diferentes" };

  const ea = normEircode(a.eircode), eb = normEircode(b.eircode);
  if (ea && eb) {
    if (ea === eb) return { verdict: "same", reason: "Mesmo Eircode" };
    return { verdict: "different", reason: "Eircodes diferentes" };
  }

  const addrA = norm(a.addressLine), addrB = norm(b.addressLine);
  const devA = norm(a.developmentName), devB = norm(b.developmentName);
  const sameAddr = !!addrA && addrA === addrB;
  const sameDev = !!devA && devA === devB;
  const bedsMatch = a.bedrooms === null || b.bedrooms === null || a.bedrooms === b.bedrooms;

  if ((sameAddr || sameDev) && ua && ub && ua === ub && bedsMatch)
    return { verdict: "same", reason: "Mesmo endereço/empreendimento e mesma unidade" };

  if (sameAddr && a.propertyType === "house" && b.propertyType === "house" && bedsMatch)
    return { verdict: "same", reason: "Mesma casa (endereço único)" };

  if ((sameAddr || sameDev) && bedsMatch && priceClose(a.priceMonthly, b.priceMonthly, 0.05))
    return { verdict: "possible", reason: "Mesmo endereço/empreendimento sem unidade confirmada" };

  return { verdict: "different", reason: "Sem correspondência suficiente" };
}
