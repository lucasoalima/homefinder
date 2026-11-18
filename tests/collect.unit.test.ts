import { describe, expect, it, vi } from "vitest";
import { daftCardToRaw, parseDaftDetail, parseDaftSearch } from "@/collect/connectors/daft";
import { fromJsonLd } from "@/collect/connectors/generic";
import { classifyResponse } from "@/collect/diagnose";
import { CreditBudget, FirecrawlFetcher } from "@/collect/fetchers/firecrawl";
import { describeRobots, fetchRobots, isAllowed, parseRobots } from "@/collect/robots";
import { normalizeRawListing } from "@/domain/normalize";
import { PRS_CARD, daftCard, daftDetailHtml, daftSearchHtml } from "./fixtures/daft";

describe("robots.txt", () => {
  const rules = { status: "found" as const, groups: parseRobots(`
User-agent: *
Disallow: /auth/
Disallow: /*?*savedSearch
Allow: /auth/public
Crawl-delay: 2

User-agent: BadBot
Disallow: /`) };
  it("aplica a regra mais longa e Allow no empate", () => {
    expect(isAllowed(rules, "https://x.ie/property-for-rent/dublin").allowed).toBe(true);
    expect(isAllowed(rules, "https://x.ie/auth/signin").allowed).toBe(false);
    expect(isAllowed(rules, "https://x.ie/auth/public/page").allowed).toBe(true);
    expect(isAllowed(rules, "https://x.ie/search?a=1&savedSearch=2").allowed).toBe(false);
  });
  it("usa o grupo do agente específico e lê crawl-delay", () => {
    expect(isAllowed(rules, "https://x.ie/anything", "BadBot/1.0").allowed).toBe(false);
    expect(isAllowed(rules, "https://x.ie/").crawlDelay).toBe(2);
  });
  it("robots ausente libera tudo", () => {
    expect(isAllowed({ status: "absent", groups: [] }, "https://x.ie/a").allowed).toBe(true);
  });
});

describe("classifyResponse distingue os tipos de falha", () => {
  const big = "<html>" + "x".repeat(40000) + "</html>";
  it.each([
    [403, "<html><title>Just a moment...</title></html>", "https://x.ie/a", "antibot_challenge"],
    [200, "<html><title>Security Check</title></html>", "https://x.ie/a", "antibot_challenge"],
    [429, "", "https://x.ie/a", "rate_limited"],
    [404, "", "https://x.ie/a", "not_found"],
    [200, "<html>form</html>", "https://x.ie/auth/signin", "auth_required"],
    [500, big, "https://x.ie/a", "http_error"],
  ])("%i %s", (status, html, url, kind) => expect(classifyResponse(status, html, url)).toBe(kind));
  it("página grande com reCAPTCHA de formulário não é bloqueio", () => {
    expect(classifyResponse(200, `<html><title>Flat to rent</title><script src="recaptcha"></script>${"x".repeat(40000)}</html>`, "https://x.ie/a")).toBeNull();
  });
});

describe("conector Daft", () => {
  it("extrai cards do __NEXT_DATA__ com foto, coordenadas e anunciante", () => {
    const { listings, extractor } = parseDaftSearch(daftSearchHtml([daftCard(1), daftCard(2)]));
    expect(extractor).toBe("next-data");
    expect(listings).toHaveLength(2);
    expect(listings[0]).toMatchObject({ externalId: "1", bedrooms: 1, lat: 53.29, lng: -6.135, agentName: "Test Lettings Dún Laoghaire", wholePropertySection: true });
    expect(listings[0].photoUrls).toHaveLength(2);
    const n = normalizeRawListing(listings[0]);
    expect(n).toMatchObject({ priceMonthly: 1950, neighbourhood: "Dún Laoghaire", propertyType: "apartment", sharedFacilities: false });
  });
  it("separa cada tipo de unidade de empreendimentos PRS", () => {
    const raws = daftCardToRaw(PRS_CARD.listing);
    expect(raws.map((r) => r.externalId)).toEqual(["9000-1", "9000-2"]);
    expect(raws[0]).toMatchObject({ bedrooms: 0, priceText: "€1,995 per month", developmentName: PRS_CARD.listing.title });
    expect(raws[0].url).toMatch(/9001$/);
    expect(normalizeRawListing(raws[1]).priceMonthly).toBe(2450);
  });
  it("sem __NEXT_DATA__, cai para links de anúncio", () => {
    const html = `<a href="/for-rent/1-a-road-dalkey-co-dublin/123">x</a><a href="/for-sale/z/9">y</a>`;
    const { listings, extractor } = parseDaftSearch(html);
    expect(extractor).toBe("html-links");
    expect(listings.map((l) => l.externalId)).toEqual(["123"]);
  });
  it("detalhe traz descrição, pets e disponibilidade", () => {
    const [raw] = parseDaftSearch(daftSearchHtml([daftCard(7)])).listings;
    const d = parseDaftDetail(daftDetailHtml(7, "Lovely flat. Two cats allowed. Available from 20th February 2027.", ["Furnished", "Parking"]), raw);
    const n = normalizeRawListing(d);
    expect(n).toMatchObject({ petPolicy: "two_cats_allowed", furnished: true });
    expect(n.availableFrom).toMatch(/february 2027/i);
  });
});

describe("conector genérico — JSON-LD", () => {
  it("lê ItemList de residências", () => {
    const ld = { "@context": "https://schema.org", "@type": "ItemList", itemListElement: [
      { "@type": "ListItem", item: { "@type": "Apartment", name: "2 bed, Glenageary", url: "/lettings/2-bed-glenageary-55123", address: { streetAddress: "1 Test Park", addressLocality: "Glenageary" }, numberOfRooms: 2, offers: { price: 2100 } } },
    ] };
    const out = fromJsonLd(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`, "agency", "https://agency.ie/rent");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ url: "https://agency.ie/lettings/2-bed-glenageary-55123", externalId: "55123", priceText: "€2100 per month", bedrooms: 2 });
    expect(normalizeRawListing(out[0]).neighbourhood).toBe("Glenageary");
  });
});

describe("FirecrawlFetcher", () => {
  it("usa proxy básico por padrão, pede rawHtml e contabiliza créditos", async () => {
    const fetchImpl = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.proxy).toBe("basic");
      expect(body.formats).toEqual(["rawHtml"]);
      return new Response(JSON.stringify({ success: true, data: { rawHtml: "<html>ok</html>", metadata: { statusCode: 200, creditsUsed: 1 } } }), { status: 200 });
    });
    const budget = new CreditBudget(10);
    const f = new FirecrawlFetcher({ apiKey: "fc-test", budget, fetchImpl: fetchImpl as unknown as typeof fetch });
    const r = await f.fetch({ url: "https://www.daft.ie/x" });
    expect(r.ok).toBe(true);
    expect(budget.used).toBe(1);
  });
  it("respeita orçamento, falta de chave e conta sem créditos", async () => {
    const budget = new CreditBudget(0);
    expect((await new FirecrawlFetcher({ apiKey: "k", budget }).fetch({ url: "https://a.ie" })).ok).toBe(false);
    expect(new FirecrawlFetcher({ apiKey: undefined, budget }).available().ok).toBe(false);
    const f402 = new FirecrawlFetcher({ apiKey: "k", budget: new CreditBudget(5), fetchImpl: (async () => new Response("{}", { status: 402 })) as unknown as typeof fetch });
    const r = await f402.fetch({ url: "https://a.ie" });
    expect(r.ok === false && r.kind).toBe("budget_exceeded");
  });
  it("reporta o status que o SITE devolveu ao Firecrawl", async () => {
    const f = new FirecrawlFetcher({ apiKey: "k", budget: new CreditBudget(5), fetchImpl: (async () =>
      new Response(JSON.stringify({ success: true, data: { rawHtml: "<title>Just a moment...</title>", metadata: { statusCode: 403 } } }), { status: 200 })) as unknown as typeof fetch });
    const r = await f.fetch({ url: "https://a.ie" });
    expect(r.ok === false && r.kind).toBe("antibot_challenge");
  });
});

describe("robots.txt — diferencia desafio anti-bot de arquivo ausente", () => {
  const fake = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch;
  it("403 com página de desafio = 'blocked', não 'absent'", async () => {
    const r = await fetchRobots("https://x.test", fake(403, "<html><title>Just a moment...</title><script src='/cdn-cgi/challenge-platform/h'></script></html>"));
    expect(r).toMatchObject({ status: "blocked", httpStatus: 403 });
    expect(describeRobots(r, "https://x.test/a")).toMatch(/não lido — desafio anti-bot \(Cloudflare\), HTTP 403/);
  });
  it("404 = sem robots.txt", async () => {
    const r = await fetchRobots("https://x.test", fake(404, "not found"));
    expect(r.status).toBe("absent");
    expect(isAllowed(r, "https://x.test/a").allowed).toBe(true);
  });
  it("500 = inacessível", async () => {
    expect((await fetchRobots("https://x.test", fake(500, "err"))).status).toBe("unreachable");
  });
});
