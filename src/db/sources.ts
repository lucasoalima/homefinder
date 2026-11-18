import type { Source } from "./schema";

type SourceSeed = Pick<Source, "key" | "name" | "kind" | "baseUrl" | "accessStatus" | "accessNotes">;
const AUDIT = "Validar com `npm run probe` (testa HTTP, Firecrawl e navegador; lê robots.txt).";

/** Fontes do briefing. Adicionar uma fonte = adicionar uma linha aqui (+ conector na Etapa 2). */
export const SOURCE_REGISTRY: SourceSeed[] = [
  { key: "spotahome", name: "Spotahome", kind: "student", baseUrl: "https://www.spotahome.com", accessStatus: "unknown", accessNotes: AUDIT },
  { key: "housinganywhere", name: "HousingAnywhere", kind: "student", baseUrl: "https://housinganywhere.com", accessStatus: "unknown", accessNotes: AUDIT },
  { key: "uniplaces", name: "Uniplaces", kind: "student", baseUrl: "https://www.uniplaces.com", accessStatus: "unknown", accessNotes: AUDIT },
  { key: "iadt-studentpad", name: "IADT Studentpad", kind: "student", baseUrl: null, accessStatus: "unknown", accessNotes: AUDIT },
  { key: "letpad", name: "Letpad", kind: "student", baseUrl: null, accessStatus: "unknown", accessNotes: AUDIT },
  {
    key: "daft", name: "Daft.ie", kind: "portal", baseUrl: "https://www.daft.ie", accessStatus: "unknown",
    accessNotes: "Busca de aluguel acessível por requisição direta (HTML com preços) em 14/11/2026. Termos de uso: página do help center recusou leitura automatizada — revisar manualmente. API oficial (api.daft.ie) é voltada a clientes comerciais.",
  },

  { key: "rent-ie", name: "Rent.ie", kind: "portal", baseUrl: "https://www.rent.ie", accessStatus: "unknown", accessNotes: AUDIT },
  { key: "myhome", name: "MyHome.ie", kind: "portal", baseUrl: "https://www.myhome.ie", accessStatus: "unknown", accessNotes: AUDIT },
  { key: "property-ie", name: "Property.ie", kind: "portal", baseUrl: "https://www.property.ie", accessStatus: "unknown", accessNotes: AUDIT },
  { key: "movein", name: "MoveIn.ie", kind: "portal", baseUrl: null, accessStatus: "unknown", accessNotes: AUDIT },
  { key: "rentfinder", name: "Rentfinder.ie", kind: "aggregator", baseUrl: null, accessStatus: "unknown", accessNotes: AUDIT },
  ...[
    "Haven Homes", "Haines", "Pear Tree Properties", "Downey Property", "Ed Dempsey & Associates",
    "DNG Lettings", "Sherry FitzGerald", "Hooke & MacDonald", "Hali Cherrywood", "Occu",
  ].map((name) => ({
    key: name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-"),
    name,
    kind: "agency" as const,
    baseUrl: null,
    accessStatus: "unknown" as const,
    accessNotes: "URL oficial a confirmar. " + AUDIT,
  })),
];
