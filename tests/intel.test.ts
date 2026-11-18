import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, runMigrations, type DB } from "@/db/client";
import { listingChanges, listings, photos, replyMessages, sources } from "@/db/schema";
import { seed } from "@/db/seed";
import { complete, parseJsonObject } from "@/ai/anthropic";
import { applyReply, keepVerified, saveReply, type ReplyExtraction } from "@/ai/replies";
import { analyzeListingPhotos, visualOverallMap } from "@/ai/vision";
import { collectChanges, digestText, runNotifications, type Notifier } from "@/notify/digest";
import { shouldRun } from "@/schedule/scheduler";
import { parseFinancialRequirements } from "@/domain/financial";

const reply = (text: string) => new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });

let db: DB;
let src: number;
beforeEach(() => {
  db = createDb(":memory:");
  runMigrations(db);
  seed(db);
  src = db.select().from(sources).where(eq(sources.key, "daft")).get()!.id;
});
const add = (p: Partial<typeof listings.$inferInsert>) =>
  db.insert(listings).values({ title: "L", sourceId: src, externalId: String(Math.random()), propertyType: "apartment", sharedFacilities: false, availabilityStatus: "available", priceMonthly: 1900, ...p }).returning().get();

describe("cliente Anthropic", () => {
  it("monta a requisição da Messages API com modelo configurável", async () => {
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body));
      expect(b.model).toBe("claude-test");
      expect((init?.headers as Record<string, string>)["anthropic-version"]).toBe("2023-06-01");
      return reply("ok");
    });
    const r = await complete({ apiKey: "k", model: "claude-test", fetchImpl: fetchImpl as unknown as typeof fetch }, "sys", [{ type: "text", text: "hi" }]);
    expect(r.text).toBe("ok");
  });
  it("extrai JSON mesmo dentro de bloco de código", () => {
    expect(parseJsonObject('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe("análise de fotos", () => {
  it("só usa fotos permitidas e não ilustrativas; grava notas; unidade-modelo marca promocional", async () => {
    const l = add({});
    db.insert(photos).values([
      { listingId: l.id, url: "https://img/1.jpg", embedAllowed: true, position: 0, isModelUnit: true },
      { listingId: l.id, url: "https://img/2.jpg", embedAllowed: false, position: 1 },
      { listingId: l.id, url: "https://img/3.jpg", embedAllowed: true, isIllustrative: true, position: 2 },
    ]).run();
    const fetchImpl = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const imgs = JSON.parse(String(init?.body)).messages[0].content.filter((c: { type: string }) => c.type === "image");
      expect(imgs.map((i: { source: { url: string } }) => i.source.url)).toEqual(["https://img/1.jpg"]);
      return reply(JSON.stringify({ scores: { modernity: 8, condition: 7, finishes: 7, kitchen: 8, bathroom: null, naturalLight: 9, furniture: 6, overall: 7.5 }, looksPromotional: false, notes: "Cozinha moderna; banheiro não aparece." }));
    });
    const a = await analyzeListingPhotos(db, { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch }, l.id);
    expect(a).toMatchObject({ looksPromotional: true, photoCount: 1 });
    expect(a.scores.bathroom).toBeNull();
    expect(visualOverallMap(db).get(l.id)).toBe(7.5);
  });
  it("sem fotos permitidas não chama a IA", async () => {
    const l = add({});
    const fetchImpl = vi.fn();
    await expect(analyzeListingPhotos(db, { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch }, l.id)).rejects.toThrow(/Nenhuma foto/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("respostas das imobiliárias", () => {
  const EMAIL = "Hi Lucas,\nThanks for your enquiry. We don't require Irish employment as long as you can show 6 months' rent in savings. A guarantor is not needed. Unfortunately no pets are allowed in this building.\nDeposit is one month's rent.";
  const extraction: ReplyExtraction = {
    requiresIrishEmployment: { value: false, quote: "We don't require Irish employment" },
    acceptsBankStatements: { value: true, quote: "as long as you can show 6 months' rent in savings" },
    minMonthlyIncome: null,
    requiresGuarantor: { value: false, quote: "A guarantor is not needed" },
    acceptsForeignDocuments: { value: true, quote: "Brazilian documents are fine" }, // NÃO está no e-mail
    ppsOrIrpAtApplication: null,
    twoCatsAllowed: { value: false, quote: "no pets are allowed in this building" },
    acceptsStudents: null, monthlyRent: null,
    deposit: { value: 1900, quote: "Deposit is one month's rent" },
    availableFrom: null,
    summary: "Não exigem emprego nem fiador, mas não aceitam pets.",
  };

  it("descarta fatos sem citação literal no e-mail", () => {
    const k = keepVerified(extraction, EMAIL);
    expect(k.acceptsForeignDocuments).toBeNull();
    expect(k.requiresGuarantor?.value).toBe(false);
  });
  it("guarda o original, extrai, e só aplica quando pedido — com a citação como evidência", async () => {
    const l = add({});
    const fetchImpl = async () => reply(JSON.stringify(extraction));
    const r = await saveReply(db, l.id, EMAIL, { apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.body).toBe(EMAIL.trim());
    expect(db.select().from(listings).where(eq(listings.id, l.id)).get()?.petPolicy).toBe("not_stated"); // nada aplicado ainda
    applyReply(db, r.id);
    const after = db.select().from(listings).where(eq(listings.id, l.id)).get()!;
    expect(after.petPolicy).toBe("prohibited");
    expect(after.deposit).toBe(1900);
    const fin = parseFinancialRequirements(after.financialRequirements)!;
    expect(fin.requiresGuarantor).toMatchObject({ status: "confirmed", value: false });
    expect(fin.requiresGuarantor.evidence).toContain("A guarantor is not needed");
    expect(fin.acceptsForeignDocuments.status).toBe("unknown");
    expect(db.select().from(replyMessages).get()?.appliedAt).not.toBeNull();
  });
  it("sem chave de IA a resposta é guardada mesmo assim", async () => {
    const l = add({});
    const r = await saveReply(db, l.id, EMAIL, null);
    expect(r.extracted).toBeNull();
    expect(db.select().from(listings).where(eq(listings.id, l.id)).get()?.contactStatus).toBe("reply_received");
  });
});

describe("novidades e notificações", () => {
  it("filtra o que interessa: novos elegíveis, preço e remoção de favoritos", () => {
    const ok = add({ title: "Bom" });
    const bad = add({ title: "Proibido", petPolicy: "prohibited" });
    const fav = add({ title: "Fav", userStatus: "favorite" });
    const t = "2026-11-10T00:00:00.000Z";
    db.insert(listingChanges).values([
      { listingId: ok.id, kind: "new", changedAt: t },
      { listingId: bad.id, kind: "new", changedAt: t },
      { listingId: ok.id, kind: "price", oldValue: "2000", newValue: "1900", changedAt: t },
      { listingId: fav.id, kind: "removed", changedAt: t },
    ]).run();
    const items = collectChanges(db, "2026-11-01T00:00:00.000Z");
    expect(items.map((i) => `${i.kind}:${i.listing.title}`).sort()).toEqual(["new:Bom", "price_down:Bom", "removed:Fav"]);
    const text = digestText(items, "http://localhost:3000");
    expect(text).toContain("Baixou o preço");
    expect(text).toContain("http://localhost:3000/listings/");
  });
  it("cursor só avança quando algum canal entrega", async () => {
    const l = add({});
    db.insert(listingChanges).values({ listingId: l.id, kind: "new", changedAt: new Date().toISOString() }).run();
    const failing: Notifier = { name: "x", send: async () => { throw new Error("down"); } };
    const r1 = await runNotifications(db, [failing]);
    expect(r1).toMatchObject({ sent: 0, items: 1 });
    const send = vi.fn(async () => undefined);
    const r2 = await runNotifications(db, [{ name: "ok", send }]);
    expect(r2).toMatchObject({ sent: 1, items: 1 });
    const r3 = await runNotifications(db, [{ name: "ok", send }]);
    expect(r3.items).toBe(0); // não repete
  });
});

describe("agendador", () => {
  const cfg = { everyHours: 6, startHour: 7, endHour: 23, timeZone: "Europe/Dublin" };
  it("respeita intervalo e janela de horário", () => {
    expect(shouldRun(null, new Date("2026-11-14T10:00:00Z"), cfg)).toBe(true);
    expect(shouldRun("2026-11-14T08:00:00Z", new Date("2026-11-14T10:00:00Z"), cfg)).toBe(false);
    expect(shouldRun("2026-11-14T03:00:00Z", new Date("2026-11-14T10:00:00Z"), cfg)).toBe(true);
    expect(shouldRun(null, new Date("2026-11-14T02:00:00Z"), cfg)).toBe(false); // madrugada em Dublin
  });
});
