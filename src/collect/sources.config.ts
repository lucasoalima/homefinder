import type { FirecrawlProxy } from "./fetchers/firecrawl";
import type { FetchMethod } from "./types";

export interface SourceConfig {
  key: string;
  connector: "daft" | "generic" | "myhome";
  /** Métodos tentados em ordem até um funcionar. */
  methods: FetchMethod[];
  searchUrls: string[];
  /** Regex de URL de anúncio (usado quando a página não tem dados estruturados). */
  listingUrlPattern?: string;
  /** Descarta anúncios fora dos bairros-alvo (para buscas amplas, ex.: "Dublin" inteiro). */
  requireTargetArea?: boolean;
  respectRobots: boolean;
  firecrawlProxy: FirecrawlProxy;
  maxPages: number;
  /** Páginas de detalhe lidas por execução (custo/tempo). */
  maxDetailPerRun: number;

  delayMs: number;
  /** URLs ainda não confirmadas na prática — o probe valida. */
  urlsVerified: boolean;
  notes?: string;
}

const defaults = {
  methods: ["http", "firecrawl", "playwright"] as FetchMethod[],
  respectRobots: true,
  firecrawlProxy: "basic" as FirecrawlProxy,
  maxPages: 5,
  maxDetailPerRun: 25,
  delayMs: 2500,
  urlsVerified: false,
};

// Áreas do Daft. ✓ = endereço confirmado no próprio site em 14/11/2026 (páginas e links de "Nearby locations").
// As demais seguem o mesmo padrão; se não existirem, a busca registra "página não encontrada" e segue.
// Sem filtro de preço na URL (o nome do parâmetro não pôde ser confirmado): o teto de €2.200 é aplicado no app.
export const DAFT_AREAS = [
  "dun-laoghaire-dublin", // ✓ ~40 anúncios
  "glenageary-dublin", // ✓
  "monkstown-dublin", // ✓
  "sandycove-dublin", // ✓
  "dalkey-dublin", // ✓
  "killiney-dublin", // ✓
  "blackrock-dublin", // ✓
  "sandyford-dublin", // ✓
  "bray-wicklow", // ✓
  "glasthule-dublin",
  "sallynoggin-dublin",
  "ballybrack-dublin",
  "cabinteely-dublin",
  "cherrywood-dublin",
  "stillorgan-dublin",
  "booterstown-dublin",
];

export const MYHOME_LOCALITIES = [
  // "blackrock" não existe como localidade no MyHome (HTTP 404 em 14/11/2026): coberto pela região Dublin South County.
  "dun-laoghaire", "glenageary", "monkstown", "sandycove", "glasthule", "dalkey", "killiney",
  "booterstown", "sallynoggin", "ballybrack", "cabinteely", "cherrywood", "stillorgan", "sandyford",
];

export const SOURCE_CONFIGS: Record<string, SourceConfig> = {
  daft: {
    ...defaults,
    key: "daft",
    connector: "daft",
    searchUrls: DAFT_AREAS.map((a) => `https://www.daft.ie/property-for-rent/${a}`),
    // Firecrawl primeiro: em 14/11/2026 o Daft passou a servir desafio Cloudflare (cType managed, com caixa
    // "Verify you are human") ao navegador — headless e visível — e ao HTTP direto, a partir da sua internet
    // (snapshots em data/snapshots/*.FALHA-*.html). Começar por eles só gerava 2 bloqueios por busca vindos do seu IP.
    // Os três métodos continuam na cadeia: se o Firecrawl falhar ou faltar a chave, navegador e HTTP são tentados.
    methods: ["firecrawl", "playwright", "http"],
    maxPages: 5,
    maxDetailPerRun: 80,
    delayMs: 2000,
    urlsVerified: true,
    notes: "Busca e anúncios lidos com sucesso por acesso automatizado em 14/11/2026; paginação ?page=N; anúncio expirado redireciona para a busca.",
  },
  "rent-ie": { ...defaults, key: "rent-ie", connector: "generic", searchUrls: ["https://www.rent.ie/houses-to-let/renting_dublin/"], requireTargetArea: true },
  myhome: {
    ...defaults,
    key: "myhome",
    connector: "myhome",
    // Localidades no padrão dos LocalityUrls reais do site (".../property-to-rent-in-<localidade>"); a que o site
    // não reconhecer é pulada (o conector confere Request.SearchRequest.LocalityIds na própria resposta).
    // A região "Dublin South County" cobre o resto, filtrada pelos bairros-alvo.
    searchUrls: [
      ...MYHOME_LOCALITIES.map((l) => `https://www.myhome.ie/rentals/dublin/property-to-rent-in-${l}`),
      "https://www.myhome.ie/rentals/wicklow/property-to-rent-in-bray",
      "https://www.myhome.ie/rentals/dublin-south-county/property-to-rent",
    ],
    requireTargetArea: true,
    methods: ["http", "firecrawl", "playwright"],
    maxPages: 8,
    maxDetailPerRun: 60,
    delayMs: 2000,
    notes: "Dados no ng-state (Angular). Validar áreas com npm run validate:myhome.",
  },
  "property-ie": { ...defaults, key: "property-ie", connector: "generic", searchUrls: ["https://www.property.ie/property-to-let/dublin/"], requireTargetArea: true },
  spotahome: { ...defaults, key: "spotahome", connector: "generic", searchUrls: ["https://www.spotahome.com/dublin"], requireTargetArea: true },
  housinganywhere: { ...defaults, key: "housinganywhere", connector: "generic", searchUrls: ["https://housinganywhere.com/s/Dublin--Ireland"], requireTargetArea: true },
  uniplaces: { ...defaults, key: "uniplaces", connector: "generic", searchUrls: ["https://www.uniplaces.com/accommodation/dublin"], requireTargetArea: true },
  "sherry-fitzgerald": { ...defaults, key: "sherry-fitzgerald", connector: "generic", searchUrls: [], notes: "Domínio: sherryfitz.ie — o probe sugere a página de aluguel." },
  "dng-lettings": { ...defaults, key: "dng-lettings", connector: "generic", searchUrls: [], notes: "Domínio: dng.ie — o probe sugere a página de aluguel." },
  "hooke-and-macdonald": { ...defaults, key: "hooke-and-macdonald", connector: "generic", searchUrls: [], notes: "Domínio: hookemacdonald.ie — o probe sugere a página de aluguel." },
};

/** Domínios conhecidos para o probe procurar a página de aluguel automaticamente. */
export const HOME_PAGES: Record<string, string> = {
  "sherry-fitzgerald": "https://www.sherryfitz.ie/",
  "dng-lettings": "https://www.dng.ie/",
  "hooke-and-macdonald": "https://www.hookemacdonald.ie/",
};

export function getSourceConfig(key: string): SourceConfig {
  return SOURCE_CONFIGS[key] ?? { ...defaults, key, connector: "generic", searchUrls: [] };
}
