import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildActions, capturePhotos } from "@/photos/capture";
import { displayUrl, isCached, photoKey, readPhoto, savePhoto } from "@/photos/store";

const PHOTO = "https://media.daft.ie/eyJrZXkiOiJkLzUvYS5KUEVHIn0=?signature=abc";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeEach(() => { process.env.PHOTO_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hf-photos-")); });

describe("cópia local das fotos", () => {
  it("chave estável: a assinatura da URL do Daft pode mudar sem gerar outra foto", () => {
    expect(photoKey(PHOTO)).toBe(photoKey(PHOTO.replace("abc", "xyz")));
    expect(photoKey(PHOTO)).not.toBe(photoKey("https://media.daft.ie/outra?signature=abc"));
  });
  it("sem cópia mostra a URL original; com cópia mostra /api/photos/<chave> e serve com o tipo certo", () => {
    expect(displayUrl(PHOTO)).toBe(PHOTO);
    savePhoto(PHOTO, PNG);
    expect(isCached(PHOTO)).toBe(true);
    expect(displayUrl(PHOTO)).toBe(`/api/photos/${photoKey(PHOTO)}`);
    expect(readPhoto(photoKey(PHOTO))).toMatchObject({ type: "image/png" });
    expect(readPhoto("../../etc/passwd")).toBeNull();
  });
});

describe("captura pelo navegador do Firecrawl", () => {
  it("uma ação de mostrar + captura por foto, na página do anúncio", () => {
    const a = buildActions(["u1", "u2"]) as { type: string }[];
    expect(a.map((x) => x.type)).toEqual(["wait", "executeJavascript", "wait", "screenshot", "executeJavascript", "wait", "screenshot"]);
  });
  it("salva só as fotos que carregaram; foto que falhou na página não vira captura", async () => {
    const saved: string[] = [];
    let body: { url?: string; actions?: unknown[] } = {};
    const fake = (async (url: string, init?: RequestInit) => {
      if (url.endsWith("/v2/scrape")) {
        body = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ success: true, data: { metadata: { statusCode: 200, creditsUsed: 1 }, actions: { javascriptReturns: [{ value: "ok 1440x960" }, { value: "erro" }], screenshots: ["https://shots/1.png", "https://shots/2.png"] } } }));
      }
      return new Response(PNG);
    }) as unknown as typeof fetch;
    const r = await capturePhotos("https://www.daft.ie/for-rent/x/1", ["p1", "p2"], (u) => saved.push(u), { apiKey: "k", fetchImpl: fake });
    expect(body.url).toBe("https://www.daft.ie/for-rent/x/1");
    expect(r).toMatchObject({ saved: 1, failed: 1, credits: 1 });
    expect(saved).toEqual(["p1"]);
  });
  it("página do anúncio bloqueada: nada é salvo e o motivo fica registrado", async () => {
    const fake = (async () => new Response(JSON.stringify({ success: true, data: { metadata: { statusCode: 403, creditsUsed: 1 }, actions: { javascriptReturns: [], screenshots: [] } } }))) as unknown as typeof fetch;
    const r = await capturePhotos("https://www.daft.ie/for-rent/x/1", ["p1"], () => { throw new Error("não deveria salvar"); }, { apiKey: "k", fetchImpl: fake });
    expect(r.saved).toBe(0);
    expect(r.errors[0]).toMatch(/HTTP 403/);
  });
});

describe("Daft: mesma foto em tamanhos diferentes e galeria lida da página", () => {
  const daftUrl = (key: string, w: number) => "https://media.daft.ie/" + Buffer.from(JSON.stringify({ bucket: "b", edits: { resize: { fit: "cover", width: w } }, key })).toString("base64") + "?signature=s";
  it("720×480 (busca) e 1440×960 (anúncio) do mesmo arquivo usam a mesma cópia local", () => {
    expect(photoKey(daftUrl("d/5/a.JPEG", 720))).toBe(photoKey(daftUrl("d/5/a.JPEG", 1440)));
    savePhoto(daftUrl("d/5/a.JPEG", 1440), PNG);
    expect(isCached(daftUrl("d/5/a.JPEG", 720))).toBe(true);
  });
  it("captureDaftGallery: lê a lista na página, captura cada foto e devolve a galeria completa", async () => {
    const { captureDaftGallery } = await import("@/photos/capture");
    const gallery = [daftUrl("x/1.JPEG", 1440), daftUrl("x/2.JPEG", 1440)];
    const fake = (async (url: string) => {
      if (url.endsWith("/v2/scrape")) return new Response(JSON.stringify({ success: true, data: { metadata: { statusCode: 200, creditsUsed: 1 }, actions: {
        javascriptReturns: [{ value: JSON.stringify(gallery) }, { value: `ok 1440x960|${gallery[0]}` }, { value: `ok 1440x960|${gallery[1]}` }, { value: "none" }],
        screenshots: ["https://s/1", "https://s/2", "https://s/3"] } } }));
      return new Response(PNG);
    }) as unknown as typeof fetch;
    const saved: string[] = [];
    const r = await captureDaftGallery("https://www.daft.ie/for-rent/x/1", (u) => saved.push(u), { apiKey: "k", max: 3, fetchImpl: fake });
    expect(r.gallery).toEqual(gallery);
    expect(saved).toEqual(gallery);
    expect(r).toMatchObject({ saved: 2, failed: 0, credits: 1 });
  });
});

describe("a busca não encolhe a galeria do anúncio", () => {
  it("9 fotos da busca não substituem as 15 do anúncio", async () => {
    const { createDb, runMigrations } = await import("@/db/client");
    const { seed } = await import("@/db/seed");
    const schema = await import("@/db/schema");
    const { replacePhotos } = await import("@/collect/ingest");
    const { eq } = await import("drizzle-orm");
    const db = createDb(":memory:"); runMigrations(db); seed(db);
    const l = db.insert(schema.listings).values({ externalId: "g", title: "g", propertyType: "apartment" }).returning().get();
    replacePhotos(db, l.id, Array.from({ length: 15 }, (_, i) => `https://x/${i}`), true, "p");
    replacePhotos(db, l.id, Array.from({ length: 9 }, (_, i) => `https://y/${i}`), true, "p");
    const rows = db.select().from(schema.photos).where(eq(schema.photos.listingId, l.id)).all();
    expect(rows).toHaveLength(15);
    expect(rows[0].url).toBe("https://x/0");
  });
});
