import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB } from "@/db/client";
import { agencies, contactEvents, emailDrafts, listings, type EmailDraft, type Listing } from "@/db/schema";
import { buildEnquiry, isValidEmail, type Sender } from "@/domain/email";
import { HOUSEHOLD } from "@/domain/types";

export const CONTACT_STATUSES = [
  "not_contacted", "draft_ready", "email_sent", "awaiting_reply", "reply_received", "more_info_needed",
  "application_possible", "application_unviable", "viewing_scheduled", "discarded",
] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const CONTACT_LABEL: Record<ContactStatus, string> = {
  not_contacted: "Não contatado", draft_ready: "Rascunho preparado", email_sent: "E-mail enviado",
  awaiting_reply: "Aguardando resposta", reply_received: "Resposta recebida", more_info_needed: "Informações adicionais necessárias",
  application_possible: "Candidatura possível", application_unviable: "Candidatura inviável",
  viewing_scheduled: "Visita agendada", discarded: "Descartado",
};

export function senderFromEnv(): Sender {
  return { name: process.env.SENDER_NAME?.trim() || "Lucas", phone: process.env.SENDER_PHONE?.trim() || null };
}

function logEvent(db: DB, listingIds: number[], agencyId: number | null, status: ContactStatus, note: string | null) {
  for (const listingId of listingIds) db.insert(contactEvents).values({ listingId, agencyId, status, note }).run();
}

function setStatus(db: DB, ids: number[], status: ContactStatus, onlyIf?: ContactStatus[]) {
  for (const l of db.select().from(listings).where(inArray(listings.id, ids)).all()) {
    if (onlyIf && !onlyIf.includes(l.contactStatus as ContactStatus)) continue;
    db.update(listings).set({ contactStatus: status, updatedAt: new Date().toISOString() }).where(eq(listings.id, l.id)).run();
  }
}

/** Último e-mail enviado para a imobiliária (para evitar mensagens repetidas). */
export function lastSentToAgency(db: DB, agencyId: number | null): EmailDraft | null {
  if (!agencyId) return null;
  return db.select().from(emailDrafts).where(and(eq(emailDrafts.agencyId, agencyId), eq(emailDrafts.status, "sent"))).orderBy(desc(emailDrafts.sentAt)).get() ?? null;
}

export function createDraft(db: DB, listingIds: number[], sender: Sender = senderFromEnv()): EmailDraft {
  const items = db.select().from(listings).where(inArray(listings.id, listingIds)).all();
  if (!items.length) throw new Error("Imóvel não encontrado");
  const agencyIds = [...new Set(items.map((l) => l.agencyId))];
  if (agencyIds.length > 1) throw new Error("Agrupe apenas imóveis da mesma imobiliária");
  const agencyId = agencyIds[0] ?? null;
  const agency = agencyId ? db.select().from(agencies).where(eq(agencies.id, agencyId)).get() ?? null : null;
  const ordered = listingIds.map((id) => items.find((l) => l.id === id)).filter((l): l is Listing => !!l);
  const draft = buildEnquiry(ordered, agency, sender, HOUSEHOLD);
  const row = db.insert(emailDrafts).values({
    agencyId, listingIds: ordered.map((l) => l.id), subject: draft.subject, body: draft.body,
    // Destinatário só é preenchido com e-mail verificado — nunca adivinhado.
    toAddress: agency?.emailVerified && agency.email ? agency.email : null,
  }).returning().get();
  setStatus(db, row.listingIds, "draft_ready", ["not_contacted"]);
  logEvent(db, row.listingIds, agencyId, "draft_ready", `Rascunho #${row.id}`);
  return row;
}

export function getDraft(db: DB, id: number) {
  return db.select().from(emailDrafts).where(eq(emailDrafts.id, id)).get() ?? null;
}

export function updateDraft(db: DB, id: number, patch: { toAddress?: string | null; subject?: string; body?: string }) {
  const d = getDraft(db, id);
  if (!d) throw new Error("Rascunho não encontrado");
  if (d.status === "sent" || d.status === "sending") throw new Error("Este e-mail já foi enviado e não pode ser editado");
  if (patch.toAddress && !isValidEmail(patch.toAddress)) throw new Error("Endereço de e-mail inválido");
  if (patch.subject !== undefined && !patch.subject.trim()) throw new Error("Assunto vazio");
  if (patch.body !== undefined && patch.body.trim().length < 20) throw new Error("Mensagem muito curta");
  db.update(emailDrafts).set({ ...patch, toAddress: patch.toAddress?.trim() || (patch.toAddress === "" ? null : d.toAddress), updatedAt: new Date().toISOString() }).where(eq(emailDrafts.id, id)).run();
  return getDraft(db, id)!;
}

function afterSend(db: DB, d: EmailDraft, channel: "gmail" | "mailto") {
  setStatus(db, d.listingIds, "email_sent", ["not_contacted", "draft_ready"]);
  logEvent(db, d.listingIds, d.agencyId, "email_sent", `${channel === "gmail" ? "Enviado pelo Gmail" : "Enviado pelo seu app de e-mail"} para ${d.toAddress ?? "destinatário não registrado"} — “${d.subject}”`);
  // O endereço que VOCÊ confirmou ao enviar passa a ser o contato verificado da imobiliária.
  if (d.agencyId && d.toAddress) {
    const a = db.select().from(agencies).where(eq(agencies.id, d.agencyId)).get();
    if (a && !a.email) db.update(agencies).set({ email: d.toAddress, emailVerified: true }).where(eq(agencies.id, a.id)).run();
  }
}

/**
 * Envio com proteção contra duplicidade: exige confirmação explícita, troca draft→sending de forma
 * atômica (dois cliques simultâneos não enviam duas vezes) e bloqueia reenvio idêntico em 24 h.
 */
export async function sendDraft(db: DB, id: number, send: (m: { to: string; subject: string; body: string }) => Promise<string>, opts: { confirmed: boolean }) {
  if (!opts.confirmed) throw new Error("Confirme que revisou a mensagem antes de enviar");
  const d = getDraft(db, id);
  if (!d) throw new Error("Rascunho não encontrado");
  if (!d.toAddress || !isValidEmail(d.toAddress)) throw new Error("Informe um destinatário válido");
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  const twin = db.select().from(emailDrafts).where(and(eq(emailDrafts.status, "sent"), eq(emailDrafts.toAddress, d.toAddress), eq(emailDrafts.subject, d.subject))).all()
    .find((x) => x.id !== d.id && (x.sentAt ?? "") > dayAgo);
  if (twin) throw new Error(`Um e-mail com o mesmo assunto já foi enviado para ${d.toAddress} nas últimas 24 h (#${twin.id})`);

  const lock = db.update(emailDrafts).set({ status: "sending", updatedAt: new Date().toISOString() })
    .where(and(eq(emailDrafts.id, id), inArray(emailDrafts.status, ["draft", "failed", "mailto_opened"]))).run();
  if (lock.changes !== 1) throw new Error("Este e-mail já foi enviado ou está sendo enviado");
  try {
    const messageId = await send({ to: d.toAddress, subject: d.subject, body: d.body });
    db.update(emailDrafts).set({ status: "sent", channel: "gmail", gmailMessageId: messageId, sentAt: new Date().toISOString(), error: null }).where(eq(emailDrafts.id, id)).run();
    const sent = getDraft(db, id)!;
    afterSend(db, sent, "gmail");
    return sent;
  } catch (e) {
    db.update(emailDrafts).set({ status: "failed", error: e instanceof Error ? e.message : String(e) }).where(eq(emailDrafts.id, id)).run();
    throw e;
  }
}

/**
 * mailto: o app não sabe se você enviou — você confirma depois de enviar no seu app de e-mail.
 * `extraIds`: outros imóveis da MESMA imobiliária que você marcou na lista do rascunho como incluídos nesse
 * e-mail — eles também passam a "E-mail enviado" (e aparecem assim ao abrir cada um).
 */
export function confirmMailtoSent(db: DB, id: number, extraIds: number[] = []) {
  const d = getDraft(db, id);
  if (!d) throw new Error("Rascunho não encontrado");
  if (d.status === "sent") return d;
  const allowed = new Set(groupableListings(db, d.agencyId, d.listingIds).map((l) => l.id));
  const extras = [...new Set(extraIds)].filter((x) => allowed.has(x));
  const listingIds = [...d.listingIds, ...extras];
  db.update(emailDrafts).set({ status: "sent", channel: "mailto", sentAt: new Date().toISOString(), listingIds }).where(eq(emailDrafts.id, id)).run();
  const sent = getDraft(db, id)!;
  afterSend(db, sent, "mailto");
  return sent;
}

export function addContactUpdate(db: DB, listingId: number, status: ContactStatus, note: string | null) {
  const l = db.select().from(listings).where(eq(listings.id, listingId)).get();
  if (!l) throw new Error("Imóvel não encontrado");
  db.update(listings).set({ contactStatus: status, updatedAt: new Date().toISOString() }).where(eq(listings.id, listingId)).run();
  db.insert(contactEvents).values({ listingId, agencyId: l.agencyId, status, note: note?.trim() || null }).run();
}

/** Outros imóveis elegíveis da mesma imobiliária ainda não contatados — candidatos a agrupar. */
export function groupableListings(db: DB, agencyId: number | null, excludeIds: number[]): Listing[] {
  if (!agencyId) return [];
  return db.select().from(listings).where(eq(listings.agencyId, agencyId)).all()
    .filter((l) => !excludeIds.includes(l.id) && l.userStatus !== "discarded" && !l.duplicateOfId && ["not_contacted", "draft_ready"].includes(l.contactStatus));
}
