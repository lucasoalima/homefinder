/** Bairros de interesse e variações de grafia encontradas em anúncios. */
export const AREAS: { name: string; aliases: string[] }[] = [
  { name: "Dún Laoghaire", aliases: ["dun laoghaire", "dún laoghaire", "dunlaoghaire", "dun leary", "dún laoire"] },
  { name: "Glasthule", aliases: ["glasthule"] },
  { name: "Sandycove", aliases: ["sandycove"] },
  { name: "Glenageary", aliases: ["glenageary"] },
  { name: "Monkstown", aliases: ["monkstown"] },
  { name: "Sallynoggin", aliases: ["sallynoggin"] },
  { name: "Mounttown", aliases: ["mounttown", "mount town"] },
  { name: "Dalkey", aliases: ["dalkey"] },
  { name: "Killiney", aliases: ["killiney"] },
  { name: "Blackrock", aliases: ["blackrock"] },
  { name: "Booterstown", aliases: ["booterstown"] },
  { name: "Cabinteely", aliases: ["cabinteely"] },
  { name: "Cherrywood", aliases: ["cherrywood"] },
  { name: "Stillorgan", aliases: ["stillorgan"] },
  { name: "Sandyford", aliases: ["sandyford"] },
  { name: "Ballybrack", aliases: ["ballybrack"] },
  { name: "Bray", aliases: ["bray"] },
];

/**
 * Chaves de roteamento Eircode da região — usadas só como DICA quando o anúncio traz apenas
 * o Eircode. Não substitui geocodificação. Validar na Etapa 3.
 */
export const EIRCODE_ROUTING_HINTS: Record<string, string> = {
  A94: "Blackrock (região)",
  A96: "Dún Laoghaire / Glenageary (região)",
  A98: "Bray (região)",
  D18: "Dublin 18 (Cabinteely / Cherrywood / Sandyford)",
};

const strip = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Detecta o bairro pelo texto (endereço/título). Retorna null em vez de adivinhar. */
export function detectArea(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = strip(text);
  for (const a of AREAS) {
    if (a.aliases.some((alias) => new RegExp(`\\b${strip(alias)}\\b`).test(t))) return a.name;
  }
  return null;
}

export function eircodeRoutingKey(eircode: string | null | undefined): string | null {
  const m = eircode?.toUpperCase().replace(/\s+/g, "").match(/^([AC-FHKNPRTV-Y]\d{2}|D6W)[0-9AC-FHKNPRTV-Y]{4}$/);
  return m ? m[1] : null;
}
