import { eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db/client";
import { contactEvents, listings, replyMessages, type ReplyMessage } from "@/db/schema";
import { parseFinancialRequirements } from "@/domain/financial";
import { emptyFinancialRequirements, type FinancialRequirements } from "@/domain/types";
import { complete, parseJsonObject, type AnthropicOpts } from "./anthropic";

const fact = <T extends z.ZodTypeAny>(v: T) => z.object({ value: v.nullable(), quote: z.string().nullable() }).nullable();
export const ReplySchema = z.object({
  requiresIrishEmployment: fact(z.boolean()),
  acceptsBankStatements: fact(z.boolean()),
  minMonthlyIncome: fact(z.string()),
  requiresGuarantor: fact(z.boolean()),
  acceptsForeignDocuments: fact(z.boolean()),
  ppsOrIrpAtApplication: fact(z.boolean()),
  twoCatsAllowed: fact(z.boolean()),
  acceptsStudents: fact(z.boolean()),
  monthlyRent: fact(z.number()),
  deposit: fact(z.number()),
  availableFrom: fact(z.string()),
  summary: z.string().max(600),
});
export type ReplyExtraction = z.infer<typeof ReplySchema>;

const SYSTEM = `You extract facts from a letting agent's reply about renting a property. For each field return {"value": ..., "quote": "..."} where quote is the EXACT sentence fragment from the email that states it, or null for the whole field if the email does not clearly say it. Never infer. Money as numbers in euros per month.
Fields: requiresIrishEmployment, acceptsBankStatements, minMonthlyIncome (text), requiresGuarantor, acceptsForeignDocuments, ppsOrIrpAtApplication (true = required at application), twoCatsAllowed, acceptsStudents, monthlyRent, deposit, availableFrom (text).
Also "summary": 2 sentences in Brazilian Portuguese. Reply with JSON only.`;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/[’‘]/g, "'").trim();

/** Descarta qualquer campo cuja citação não aparece literalmente no e-mail — evidência obrigatória. */
export function keepVerified(extraction: ReplyExtraction, original: string): ReplyExtraction {
  const text = norm(original);
  const out = { ...extraction } as Record<string, unknown>;
  for (const [k, v] of Object.entries(extraction)) {
    if (k === "summary" || v === null) continue;
    const f = v as { value: unknown; quote: string | null };
    if (f.value === null || !f.quote || !text.includes(norm(f.quote))) out[k] = null;
  }
  return out as ReplyExtraction;
}

export async function extractReply(opts: AnthropicOpts, body: string): Promise<ReplyExtraction> {
  const { text } = await complete(opts, SYSTEM, [{ type: "text", text: body.slice(0, 12000) }], 1200);
  return keepVerified(ReplySchema.parse(parseJsonObject(text)), body);
}

/** Guarda a resposta original; extrai fatos se houver chave de IA. Nada é aplicado ao imóvel sem você pedir. */
export async function saveReply(db: DB, listingId: number, body: string, opts: AnthropicOpts | null): Promise<ReplyMessage> {
  const l = db.select().from(listings).where(eq(listings.id, listingId)).get();
  if (!l) throw new Error("Imóvel não encontrado");
  if (body.trim().length < 10) throw new Error("Cole o texto da resposta");
  let extracted: ReplyExtraction | null = null;
  let extractionError: string | null = null;
  if (opts) {
    try { extracted = await extractReply(opts, body); } catch (e) { extractionError = e instanceof Error ? e.message : String(e); }
  }
  const row = db.insert(replyMessages).values({ listingId, agencyId: l.agencyId, body: body.trim(), extracted, extractionError }).returning().get();
  db.update(listings).set({ contactStatus: "reply_received", updatedAt: new Date().toISOString() }).where(eq(listings.id, listingId)).run();
  db.insert(contactEvents).values({ listingId, agencyId: l.agencyId, status: "reply_received", note: `Resposta #${row.id} registrada${extracted ? " e analisada" : ""}` }).run();
  return row;
}

/** Aplica ao imóvel os fatos verificados, guardando a citação como evidência. */
export function applyReply(db: DB, replyId: number) {
  const r = db.select().from(replyMessages).where(eq(replyMessages.id, replyId)).get();
  if (!r?.extracted) throw new Error("Resposta sem dados extraídos");
  const x = r.extracted as ReplyExtraction;
  const l = db.select().from(listings).where(eq(listings.id, r.listingId)).get()!;
  const fin: FinancialRequirements = parseFinancialRequirements(l.financialRequirements) ?? emptyFinancialRequirements();
  const ev = (q: string | null) => `Resposta da imobiliária #${r.id}: “${q}”`;
  for (const key of ["requiresIrishEmployment", "acceptsBankStatements", "minMonthlyIncome", "requiresGuarantor", "acceptsForeignDocuments", "ppsOrIrpAtApplication"] as const) {
    const f = x[key];
    if (f && f.value !== null) fin[key] = { status: "confirmed", value: f.value, evidence: ev(f.quote) };
  }
  const patch: Partial<typeof l> = { financialRequirements: fin, updatedAt: new Date().toISOString() };
  if (x.twoCatsAllowed?.value === true) { patch.petPolicy = "two_cats_allowed"; patch.petEvidence = ev(x.twoCatsAllowed.quote); }
  if (x.twoCatsAllowed?.value === false) { patch.petPolicy = "prohibited"; patch.petEvidence = ev(x.twoCatsAllowed.quote); }
  if (x.deposit?.value) patch.deposit = Math.round(x.deposit.value);
  if (x.availableFrom?.value) patch.availableFrom = x.availableFrom.value;
  db.update(listings).set(patch).where(eq(listings.id, l.id)).run();
  db.update(replyMessages).set({ appliedAt: new Date().toISOString() }).where(eq(replyMessages.id, r.id)).run();
}
