import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, runMigrations, type DB } from "@/db/client";
import { agencies, contactEvents, emailDrafts, listings, sources } from "@/db/schema";
import { seed } from "@/db/seed";
import { decrypt, encrypt } from "@/email/crypto";
import { buildMime } from "@/email/gmail";
import { addContactUpdate, confirmMailtoSent, createDraft, groupableListings, lastSentToAgency, sendDraft, updateDraft } from "@/email/service";

let db: DB;
let ids: number[];
let agencyId: number;
beforeEach(() => {
  db = createDb(":memory:");
  runMigrations(db);
  seed(db);
  const src = db.select().from(sources).where(eq(sources.key, "daft")).get()!;
  agencyId = db.insert(agencies).values({ name: "Harbour Lettings" }).returning().get().id;
  ids = [1, 2].map((n) => db.insert(listings).values({ title: `Apt ${n}`, developmentName: "Harbour Court", unit: String(n), sourceId: src.id, externalId: `h${n}`, agencyId, propertyType: "apartment", priceMonthly: 1900 + n }).returning().get().id);
});

describe("fluxo de e-mail", () => {
  it("cria rascunho sem destinatário quando a imobiliária não tem e-mail verificado", () => {
    const d = createDraft(db, [ids[0]], { name: "Lucas" });
    expect(d.toAddress).toBeNull();
    expect(d.subject).toBe("Rental Enquiry – Unit 1, Harbour Court – February 2027");
    expect(db.select().from(listings).where(eq(listings.id, ids[0])).get()?.contactStatus).toBe("draft_ready");
  });
  it("usa e-mail da imobiliária apenas se verificado", () => {
    db.update(agencies).set({ email: "a@x.ie", emailVerified: false }).where(eq(agencies.id, agencyId)).run();
    expect(createDraft(db, [ids[0]]).toAddress).toBeNull();
    db.update(agencies).set({ emailVerified: true }).where(eq(agencies.id, agencyId)).run();
    expect(createDraft(db, [ids[0]]).toAddress).toBe("a@x.ie");
  });
  it("sugere agrupar e permite um e-mail para vários imóveis da mesma imobiliária", () => {
    expect(groupableListings(db, agencyId, [ids[0]]).map((l) => l.id)).toEqual([ids[1]]);
    const d = createDraft(db, ids);
    expect(d.listingIds).toEqual(ids);
    expect(d.body).toContain("Unit 2, Harbour Court");
  });
  it("valida edições", () => {
    const d = createDraft(db, [ids[0]]);
    expect(() => updateDraft(db, d.id, { toAddress: "nope" })).toThrow(/inválido/);
    expect(updateDraft(db, d.id, { toAddress: "lettings@harbour.ie", body: d.body + "\nP.S." }).body).toMatch(/P\.S\.$/);
  });
  it("só envia com confirmação, destinatário válido e uma única vez", async () => {
    const d = createDraft(db, [ids[0]]);
    const send = vi.fn(async () => "gmail-123");
    await expect(sendDraft(db, d.id, send, { confirmed: false })).rejects.toThrow(/revisou/);
    await expect(sendDraft(db, d.id, send, { confirmed: true })).rejects.toThrow(/destinatário/);
    updateDraft(db, d.id, { toAddress: "lettings@harbour.ie" });
    const [a, b] = await Promise.allSettled([sendDraft(db, d.id, send, { confirmed: true }), sendDraft(db, d.id, send, { confirmed: true })]);
    expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(getStatus(d.id)).toBe("sent");
    expect(db.select().from(listings).where(eq(listings.id, ids[0])).get()?.contactStatus).toBe("email_sent");
    expect(db.select().from(agencies).where(eq(agencies.id, agencyId)).get()).toMatchObject({ email: "lettings@harbour.ie", emailVerified: true });
    expect(lastSentToAgency(db, agencyId)?.id).toBe(d.id);
    expect(() => updateDraft(db, d.id, { body: "x".repeat(30) })).toThrow(/já foi enviado/);
  });
  it("bloqueia reenvio idêntico em 24 h e registra falhas para nova tentativa", async () => {
    const d1 = createDraft(db, [ids[0]]);
    updateDraft(db, d1.id, { toAddress: "l@h.ie" });
    await sendDraft(db, d1.id, async () => "m1", { confirmed: true });
    const d2 = createDraft(db, [ids[0]]);
    updateDraft(db, d2.id, { toAddress: "l@h.ie" });
    await expect(sendDraft(db, d2.id, async () => "m2", { confirmed: true })).rejects.toThrow(/24 h/);
    const d3 = createDraft(db, [ids[1]]);
    updateDraft(db, d3.id, { toAddress: "l@h.ie" });
    await expect(sendDraft(db, d3.id, async () => { throw new Error("Gmail: quota"); }, { confirmed: true })).rejects.toThrow(/quota/);
    expect(getStatus(d3.id)).toBe("failed");
    await sendDraft(db, d3.id, async () => "m3", { confirmed: true });
    expect(getStatus(d3.id)).toBe("sent");
  });
  it("mailto: registra envio só quando você confirma; histórico manual", () => {
    const d = createDraft(db, [ids[0]]);
    confirmMailtoSent(db, d.id);
    expect(getStatus(d.id)).toBe("sent");
    addContactUpdate(db, ids[0], "reply_received", "Aceitam extratos; pedem 2 meses de depósito");
    const ev = db.select().from(contactEvents).where(eq(contactEvents.listingId, ids[0])).all().map((e) => e.status);
    expect(ev).toEqual(["draft_ready", "email_sent", "reply_received"]);
  });
  it("não agrupa imobiliárias diferentes", () => {
    const other = db.insert(agencies).values({ name: "Other" }).returning().get().id;
    db.update(listings).set({ agencyId: other }).where(eq(listings.id, ids[1])).run();
    expect(() => createDraft(db, ids)).toThrow(/mesma imobiliária/);
  });
});

function getStatus(id: number) { return db.select().from(emailDrafts).where(eq(emailDrafts.id, id)).get()?.status; }

describe("Gmail: MIME e criptografia", () => {
  it("monta mensagem UTF-8 sem anexos, com assunto codificado", () => {
    const raw = buildMime({ from: "me@gmail.com", to: "a@b.ie", subject: "Rental Enquiry – Dún Laoghaire", body: "Olá\nLine" });
    const text = Buffer.from(raw, "base64url").toString("utf8");
    expect(text).toContain("To: a@b.ie");
    expect(text).toContain("Subject: =?UTF-8?B?");
    expect(text).not.toMatch(/multipart|attachment/i);
    const bodyB64 = text.split("\r\n\r\n")[1].replace(/\r\n/g, "");
    expect(Buffer.from(bodyB64, "base64").toString("utf8")).toBe("Olá\r\nLine");
  });
  it("criptografa o refresh token", () => {
    const enc = encrypt("1//refresh-token", "a-long-enough-secret-key");
    expect(enc).not.toContain("refresh");
    expect(decrypt(enc, "a-long-enough-secret-key")).toBe("1//refresh-token");
    expect(() => decrypt(enc, "another-secret-key-xyz")).toThrow();
  });
});

describe("'Já enviei' incluindo outros imóveis da mesma imobiliária", () => {
  it("os marcados também ficam 'E-mail enviado' e entram no histórico do rascunho; imóvel de outra imobiliária é ignorado", async () => {
    const { createDb, runMigrations } = await import("@/db/client");
    const { seed } = await import("@/db/seed");
    const schema = await import("@/db/schema");
    const svc = await import("@/email/service");
    const { eq } = await import("drizzle-orm");
    const db = createDb(":memory:"); runMigrations(db); seed(db);
    const [ag] = db.insert(schema.agencies).values({ name: "Agência Teste" }).returning().all();
    const [other] = db.insert(schema.agencies).values({ name: "Outra" }).returning().all();
    const mk = (externalId: string, agencyId: number) => db.insert(schema.listings).values({ externalId, title: externalId, agencyId, propertyType: "apartment", priceMonthly: 1900, firstSeenAt: "2026-11-14", lastCheckedAt: "2026-11-14", updatedAt: "2026-11-14" }).returning().get();
    const a = mk("A", ag.id), b = mk("B", ag.id), c = mk("C", ag.id), x = mk("X", other.id);
    const d = svc.createDraft(db, [a.id]);
    svc.confirmMailtoSent(db, d.id, [b.id, x.id]);
    const st = (id: number) => db.select().from(schema.listings).where(eq(schema.listings.id, id)).get()!.contactStatus;
    expect(st(a.id)).toBe("email_sent");
    expect(st(b.id)).toBe("email_sent");
    expect(st(c.id)).toBe("not_contacted");
    expect(st(x.id)).toBe("not_contacted");
    expect(svc.getDraft(db, d.id)!.listingIds).toEqual([a.id, b.id]);
    expect(db.select().from(schema.contactEvents).where(eq(schema.contactEvents.listingId, b.id)).all().some((e) => e.status === "email_sent")).toBe(true);
  });
});
