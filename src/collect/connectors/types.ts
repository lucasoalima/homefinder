import type { RawListing } from "@/domain/normalize";
import type { FetchChain, FetchFail, FetchMethod, FetchRequest, FetchResult } from "../types";
import type { SourceConfig } from "../sources.config";

export type RawInput = Omit<RawListing, "photoUrls" | "features"> & { photoUrls?: string[]; features?: string[] };

export interface ConnectorContext {
  config: SourceConfig;
  fetch: FetchChain;
  /** Força um método específico (ex.: extração por LLM só existe no Firecrawl). */
  fetchWith(method: FetchMethod, req: FetchRequest): Promise<FetchResult>;
  canUse(method: FetchMethod): boolean;
  /** Mensagem de progresso para a interface ("Buscando dun-laoghaire-dublin, página 2"). */
  progress?(message: string): void;
  /** Anúncios encontrados numa página — gravados na hora para aparecerem enquanto a busca continua. */
  onBatch?(listings: RawInput[]): void;
}

export interface DiscoveryResult {
  listings: RawInput[];
  /** true quando todas as páginas de busca foram lidas — só então anúncios ausentes contam como "sumiram". */
  complete: boolean;
  pagesFetched: number;
  failures: FetchFail[];
  methodsUsed: FetchMethod[];
  extractor: string;
}

export interface Connector {
  discover(ctx: ConnectorContext): Promise<DiscoveryResult>;
  /** Lê a página do anúncio para descrição, pets, mobília etc. Null = não conseguiu. */
  enrich?(raw: RawInput, ctx: ConnectorContext): Promise<{ raw: RawInput | null; failures: FetchFail[] }>;
}
