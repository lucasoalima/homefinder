import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HttpFetcher } from "@/collect/fetchers/http";
import { PlaywrightFetcher } from "@/collect/fetchers/playwright";
import { parseDaftSearch } from "@/collect/connectors/daft";
import { fetchRobots, isAllowed } from "@/collect/robots";
import { daftCard, daftSearchHtml } from "./fixtures/daft";

/**
 * Integração real (rede local + Chromium real): valida os fetchers sem depender de sites externos.
 * /js-only monta o __NEXT_DATA__ via JavaScript — só um navegador de verdade o enxerga.
 */
let server: http.Server;
let base = "";
beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/robots.txt") { res.end("User-agent: *\nDisallow: /private\n"); return; }
    if (req.url === "/challenge") { res.writeHead(403); res.end("<html><title>Just a moment...</title></html>"); return; }
    // Verificação automática: 403 + script que grava cookie e recarrega (sem interação humana).
    if (req.url === "/auto-check") {
      if (/passed=1/.test(req.headers.cookie ?? "")) { res.setHeader("content-type", "text/html"); res.end(daftSearchHtml([daftCard(5)])); return; }
      res.writeHead(403, { "content-type": "text/html" });
      res.end(`<html><head><title>Just a moment...</title></head><body><div id="challenge-platform"></div><script>setTimeout(()=>{document.cookie="passed=1;path=/";location.reload()},800)</script></body></html>`);
      return;
    }
    // Desafio que exige pessoa (Turnstile): nunca libera sozinho.
    if (req.url === "/human-check") {
      res.writeHead(403, { "content-type": "text/html" });
      res.end(`<html><head><title>Just a moment...</title></head><body><div class="cf-turnstile"></div><script src="/cdn-cgi/challenge-platform/x.js"></script></body></html>`);
      return;
    }
    if (req.url === "/js-only") {
      const payload = JSON.stringify(daftSearchHtml([daftCard(77)])).replace(/<\//g, "<\\/");
      res.setHeader("content-type", "text/html");
      res.end(`<html><body><script>document.open();document.write(${payload});document.close();</script></body></html>`);
      return;
    }
    res.setHeader("content-type", "text/html");
    res.end(daftSearchHtml([daftCard(1), daftCard(2)]));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("HttpFetcher (rede real, servidor local)", () => {
  it("baixa e extrai", async () => {
    const r = await new HttpFetcher().fetch({ url: `${base}/search` });
    expect(r.ok).toBe(true);
    if (r.ok) expect(parseDaftSearch(r.html).listings).toHaveLength(2);
  });
  it("classifica desafio anti-bot", async () => {
    const r = await new HttpFetcher().fetch({ url: `${base}/challenge` });
    expect(r.ok === false && r.kind).toBe("antibot_challenge");
    expect(r.ok === false && r.body).toContain("Just a moment");
  });
  it("não enxerga conteúdo montado por JavaScript", async () => {
    const r = await new HttpFetcher().fetch({ url: `${base}/js-only` });
    expect(r.ok && parseDaftSearch(r.html).listings.length).toBe(0);
  });
  it("lê robots.txt real", async () => {
    const rules = await fetchRobots(base);
    expect(isAllowed(rules, `${base}/private/x`).allowed).toBe(false);
    expect(isAllowed(rules, `${base}/search`).allowed).toBe(true);
  });
});

describe("PlaywrightFetcher (Chromium real)", () => {
  const pw = new PlaywrightFetcher({ settleMs: 1500 });
  afterAll(() => pw.close());
  it("renderiza página montada por JavaScript", async (ctx) => {
    const r = await pw.fetch({ url: `${base}/js-only` });
    if (!r.ok && /Chromium indisponível/.test(r.message)) ctx.skip();
    expect(r.ok).toBe(true);
    if (r.ok) expect(parseDaftSearch(r.html).listings.map((l) => l.externalId)).toEqual(["77"]);
  }, 60_000);
});

describe("PlaywrightFetcher — verificações anti-bot", () => {
  const pw = new PlaywrightFetcher({ settleMs: 1500, challengeWaitMs: 6000 });
  const pwShort = new PlaywrightFetcher({ settleMs: 500, challengeWaitMs: 2000 });
  afterAll(async () => { await pw.close(); await pwShort.close(); });
  it("espera a verificação automática do site terminar e lê a página real", async (ctx) => {
    const r = await pw.fetch({ url: `${base}/auto-check` });
    if (!r.ok && /Chromium indisponível/.test(r.message)) ctx.skip();
    expect(r.ok).toBe(true);
    if (r.ok) expect(parseDaftSearch(r.html).listings.map((l) => l.externalId)).toEqual(["5"]);
  }, 60_000);
  it("desafio que exige interação humana não é contornado: falha classificada, corpo guardado", async (ctx) => {
    const r = await pwShort.fetch({ url: `${base}/human-check` });
    if (!r.ok && /Chromium indisponível/.test(r.message)) ctx.skip();
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.kind).toBe("antibot_challenge");
      expect(r.message).toMatch(/verificação humana.*não contornado/);
      expect(r.body).toContain("cf-turnstile");
    }
  }, 60_000);
});
