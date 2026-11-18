import { CreditBudget, FirecrawlFetcher } from "./fetchers/firecrawl";
import { HttpFetcher } from "./fetchers/http";
import { PlaywrightFetcher } from "./fetchers/playwright";
import type { SourceConfig } from "./sources.config";
import type { FetchMethod, Fetcher } from "./types";

export function createFetchers(cfg: SourceConfig, budget: CreditBudget): Partial<Record<FetchMethod, Fetcher>> {
  return {
    http: new HttpFetcher(),
    firecrawl: new FirecrawlFetcher({
      apiKey: process.env.FIRECRAWL_API_KEY || undefined,
      budget,
      proxy: cfg.firecrawlProxy,
      jsonExtraCredits: Number(process.env.FIRECRAWL_JSON_EXTRA_CREDITS ?? 4),
    }),
    playwright: process.env.PLAYWRIGHT_DISABLED === "1" ? undefined : new PlaywrightFetcher({
      headless: process.env.PLAYWRIGHT_HEADLESS !== "false",
      channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
      profileDir: process.env.PLAYWRIGHT_PROFILE_DIR || undefined,
      challengeWaitMs: process.env.PLAYWRIGHT_CHALLENGE_WAIT_MS ? Number(process.env.PLAYWRIGHT_CHALLENGE_WAIT_MS) : undefined,
    }),
  };
}

export function runBudget() {
  return new CreditBudget(Number(process.env.FIRECRAWL_RUN_CREDIT_LIMIT ?? 150));
}
