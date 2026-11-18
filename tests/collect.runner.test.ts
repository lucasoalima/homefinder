import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, runMigrations, type DB } from "@/db/client";
import { appState, listingChanges, listings, photos, sourceRuns, sources } from "@/db/schema";
import { seed } from "@/db/seed";
import { LOCK_STALE_MS, runSource } from "@/collect/runner";
import { getSourceConfig, type SourceConfig } from "@/collect/sources.config";
import type { Fetcher, FetchMethod, FetchRequest, FetchResult } from "@/collect/types";
import { daftCard, daftDetailHtml, daftSearchHtml } from "./fixtures/daft";

/** Fetcher falso: responde por função, registra as URLs pedidas. */
class FakeFetcher implements Fetcher {
  calls: string[] = [];
  constructor(public method: FetchMethod, private handler: (req: FetchRequest) => FetchResult | string) {}
  available() { return { ok: true as const }; }
  async fetch(req: FetchRequest): Promise<FetchResult> {
    this.calls.push(req.url);
    const r = this.handler(req);
    return typeof r === "string" ? { ok: true, method: this.method, url: req.url, finalUrl: req.url, status: 200, html: r, creditsUsed: 0 } : r;
  }
}
const blocked = (method: FetchMethod, url: string): FetchResult => ({ ok: false, method, url, kind: "antibot_challenge", status: 403, message: "HTTP 403" });

const noRobots = async () => ({ status: "absent" as const, groups: [] });
const noSleep = async () => undefined;

let db: DB;
let cfg: SourceConfig;
beforeEach(() => {
  db = createDb(":memory:");
  runMigrations(db);
  seed(db);
  cfg = { ...getSourceConfig("daft"), searchUrls: ["https://www.daft.ie/property-for-rent/dun-laoghaire-dublin"], maxPages: 3, delayMs: 0 };
});

function searchPage(cards: unknown[]) {
  return (req: FetchRequest) => (/\/for-rent\/.+\/\d+$/.test(new URL(req.url).pathname) ? daftDetailHtml(Number(req.url.split("/").pop()), "Pets considered. Furnished.") : daftSearchHtml(cards));
}

describe("runSource (Daft) com fetchers simulados", () => {
  it("cai para o próximo método quando um recebe desafio anti-bot e fixa o que funcionou", async () => {
    const http = new FakeFetcher("http", (r) => blocked("http", r.url));
    const fc = new FakeFetcher("firecrawl", searchPage([daftCard(1), daftCard(2)]));
    // Cenário da cadeia com HTTP antes do Firecrawl (ordem explícita — a do Daft hoje começa pelo Firecrawl).
    const rep = await runSource(db, "daft", { fetchers: { http, firecrawl: fc }, robots: noRobots, sleep: noSleep, config: { ...cfg, methods: ["http", "firecrawl"] } });
    expect(rep.status).toBe("partial"); // houve falha no http, mas coletou
    expect(rep.methodsUsed).toEqual(["firecrawl"]);
    expect(rep.stats?.created).toBe(2);
    expect(http.calls).toHaveLength(1); // depois do 1º sucesso, firecrawl vira o preferido
    const l = db.select().from(listings).where(eq(listings.externalId, "1")).get()!;
    expect(l).toMatchObject({ priceMonthly: 1950, petPolicy: "pet_friendly_unconfirmed", furnished: true, neighbourhood: "Dún Laoghaire" });
    expect(db.select().from(photos).where(eq(photos.listingId, l.id)).all()).toHaveLength(2);
  });

  it("re-execução não duplica; mudança de preço gera histórico", async () => {
    const http = new FakeFetcher("http", searchPage([daftCard(1)]));
    await runSource(db, "daft", { fetchers: { http }, robots: noRobots, sleep: noSleep, config: cfg });
    const again = await runSource(db, "daft", { fetchers: { http }, robots: noRobots, sleep: noSleep, config: cfg });
    expect(again.stats).toMatchObject({ created: 0, unchanged: 1 });
    const http2 = new FakeFetcher("http", searchPage([daftCard(1, { price: "€1,850 per month" })]));
    const third = await runSource(db, "daft", { fetchers: { http: http2 }, robots: noRobots, sleep: noSleep, config: cfg });
    expect(third.stats?.updated).toBe(1);
    const real = db.select().from(listings).where(eq(listings.isSample, false)).all();
    expect(real).toHaveLength(1);
    const ch = db.select().from(listingChanges).where(eq(listingChanges.listingId, real[0].id)).all();
    expect(ch.find((c) => c.kind === "price")).toMatchObject({ oldValue: "1950", newValue: "1850" });
  });

  it("anúncio ausente em 3 buscas completas é marcado como removido", async () => {
    await runSource(db, "daft", { fetchers: { http: new FakeFetcher("http", searchPage([daftCard(1), daftCard(2)])) }, robots: noRobots, sleep: noSleep, config: cfg });
    for (let i = 0; i < 3; i++)
      await runSource(db, "daft", { fetchers: { http: new FakeFetcher("http", searchPage([daftCard(1)])) }, robots: noRobots, sleep: noSleep, config: cfg });
    expect(db.select().from(listings).where(eq(listings.externalId, "2")).get()?.availabilityStatus).toBe("removed");
    expect(db.select().from(listings).where(eq(listings.externalId, "1")).get()?.availabilityStatus).toBe("available");
  });

  it("falha parcial não marca anúncios como removidos", async () => {
    await runSource(db, "daft", { fetchers: { http: new FakeFetcher("http", searchPage([daftCard(1), daftCard(2)])) }, robots: noRobots, sleep: noSleep, config: cfg });
    const two = { ...cfg, searchUrls: [...cfg.searchUrls, "https://www.daft.ie/property-for-rent/dalkey-dublin"] };
    for (let i = 0; i < 3; i++)
      await runSource(db, "daft", { fetchers: { http: new FakeFetcher("http", (r) => (r.url.includes("dalkey") ? blocked("http", r.url) : searchPage([daftCard(1)])(r))) }, robots: noRobots, sleep: noSleep, config: two });
    expect(db.select().from(listings).where(eq(listings.externalId, "2")).get()?.missedRuns).toBe(0);
  });

  it("Daft: Firecrawl primeiro; se ele falhar, navegador e HTTP continuam na cadeia", async () => {
    expect(getSourceConfig("daft").methods).toEqual(["firecrawl", "playwright", "http"]);
    const fc = new FakeFetcher("firecrawl", (r) => blocked("firecrawl", r.url));
    const pw = new FakeFetcher("playwright", (r) => blocked("playwright", r.url));
    const http = new FakeFetcher("http", searchPage([daftCard(7)]));
    const rep = await runSource(db, "daft", { fetchers: { firecrawl: fc, playwright: pw, http }, robots: noRobots, sleep: noSleep, config: { ...cfg, methods: getSourceConfig("daft").methods } });
    expect(rep.methodsUsed).toEqual(["http"]);
    expect(fc.calls.length).toBeGreaterThan(0);
    expect(pw.calls.length).toBeGreaterThan(0);
  });

  it("pagina até a última página", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => daftCard(100 + i));
    const http = new FakeFetcher("http", (r) => {
      if (/\/\d+$/.test(new URL(r.url).pathname)) return daftDetailHtml(1, "x");
      return new URL(r.url).searchParams.get("page") === "2" ? daftSearchHtml([daftCard(500)]) : daftSearchHtml(twenty);
    });
    const rep = await runSource(db, "daft", { fetchers: { http }, robots: noRobots, sleep: noSleep, config: { ...cfg, maxDetailPerRun: 0 } });
    expect(rep.pagesFetched).toBe(3); // página 3 repete a 1 → para
    expect(rep.found).toBe(21);
  });

  it("com o total real da busca (paging.totalResults), para na última página sem pedir páginas extras", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => daftCard(100 + i));
    const pages: string[] = [];
    const http = new FakeFetcher("http", (r) => {
      pages.push(r.url);
      return new URL(r.url).searchParams.get("page") === "2" ? daftSearchHtml([daftCard(500)], 21) : daftSearchHtml(twenty, 21);
    });
    const rep = await runSource(db, "daft", { fetchers: { http }, robots: noRobots, sleep: noSleep, config: { ...cfg, searchUrls: [cfg.searchUrls[0]], maxDetailPerRun: 0 } });
    expect(rep.pagesFetched).toBe(2);
    expect(rep.found).toBe(21);
  });

  it("trava deixada por processo morto vence em 90 s; trava viva ainda impede coleta paralela", async () => {
    const http = new FakeFetcher("http", () => daftSearchHtml([daftCard(900)], 1));
    const conf = { ...cfg, searchUrls: [cfg.searchUrls[0]], maxDetailPerRun: 0 };
    db.insert(appState).values({ key: "run_lock:daft", value: new Date().toISOString() }).run();
    expect((await runSource(db, "daft", { fetchers: { http }, robots: noRobots, sleep: noSleep, config: conf })).message).toMatch(/Já existe uma coleta/);
    db.update(appState).set({ value: new Date(Date.now() - LOCK_STALE_MS - 1000).toISOString() }).where(eq(appState.key, "run_lock:daft")).run();
    const rep = await runSource(db, "daft", { fetchers: { http }, robots: noRobots, sleep: noSleep, config: conf });
    expect(rep.found).toBe(1);
    expect(db.select().from(appState).where(eq(appState.key, "run_lock:daft")).get()).toBeUndefined();
  });

  it("robots.txt e bloqueio total resultam em 'blocked', registrado com o motivo", async () => {
    const robots = async () => ({ status: "found" as const, groups: [{ agents: ["*"], rules: [{ allow: false, path: "/property-for-rent" }] }] });
    const http = new FakeFetcher("http", () => "never");
    const rep = await runSource(db, "daft", { fetchers: { http }, robots, sleep: noSleep, config: cfg });
    expect(rep.status).toBe("blocked");
    expect(rep.failures[0].kind).toBe("robots_disallowed");
    expect(http.calls).toHaveLength(0);
    const src = db.select().from(sources).where(eq(sources.key, "daft")).get()!;
    expect(src.lastRunStatus).toMatch(/robots/);
    expect(db.select().from(sourceRuns).all()[0].status).toBe("blocked");
  });

  it("duplicata entre fontes é unida; unidade diferente do mesmo prédio não", async () => {
    await runSource(db, "daft", { fetchers: { http: new FakeFetcher("http", searchPage([daftCard(1, { title: "Apt 4, Example Court, Glasthule" })])) }, robots: noRobots, sleep: noSleep, config: cfg });
    const daftRow = db.select().from(listings).where(eq(listings.externalId, "1")).get()!;
    db.update(listings).set({ canonicalUrl: "https://shared.example/1" }).where(eq(listings.id, daftRow.id)).run();
    const { ingest } = await import("@/collect/ingest");
    const myhome = db.select().from(sources).where(eq(sources.key, "myhome")).get()!;
    ingest(db, myhome, [
      { sourceKey: "myhome", externalId: "a", url: "https://shared.example/1", title: "Apt 4 Example Court", priceText: "€1,950 per month" },
      { sourceKey: "myhome", externalId: "b", url: "https://myhome.ie/b", title: "Apt 9 Example Court", developmentName: "Example Court", unit: "9" },
    ], { complete: false });
    expect(db.select().from(listings).where(eq(listings.externalId, "a")).get()?.duplicateOfId).toBe(daftRow.id);
    expect(db.select().from(listings).where(eq(listings.externalId, "b")).get()?.duplicateOfId).toBeNull();
  });
});
