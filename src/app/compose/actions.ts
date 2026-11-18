"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { emailDrafts } from "@/db/schema";
import { gmailConfig, sendGmail, disconnectGmail } from "@/email/gmail";
import { CONTACT_STATUSES, addContactUpdate, confirmMailtoSent, createDraft, sendDraft, updateDraft } from "@/email/service";
import { log } from "@/lib/log";

const ids = z.string().transform((s) => s.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0)).pipe(z.array(z.number()).min(1).max(10));
const msg = (e: unknown) => encodeURIComponent(e instanceof Error ? e.message : String(e));

export async function createDraftAction(formData: FormData) {
  const all = [...formData.getAll("listingIds"), ...formData.getAll("extraIds")].map(String).join(",");
  const parsed = ids.safeParse(all);
  if (!parsed.success) redirect("/?error=invalid");
  let id: number;
  try {
    const replaces = Number(formData.get("replaces") ?? 0);
    if (replaces) getDb().delete(emailDrafts).where(and(eq(emailDrafts.id, replaces), eq(emailDrafts.status, "draft"))).run();
    id = createDraft(getDb(), parsed.data).id;
  } catch (e) {
    redirect(`/listings/${parsed.data[0]}?error=${msg(e)}`);
  }
  revalidatePath("/");
  redirect(`/compose/${id}`);
}

export async function saveDraftAction(formData: FormData) {
  const id = Number(formData.get("id"));
  try {
    updateDraft(getDb(), id, {
      toAddress: String(formData.get("to") ?? ""),
      subject: String(formData.get("subject") ?? ""),
      body: String(formData.get("body") ?? ""),
    });
  } catch (e) { redirect(`/compose/${id}?error=${msg(e)}`); }
  redirect(`/compose/${id}?saved=1`);
}

export async function sendDraftAction(formData: FormData) {
  const id = Number(formData.get("id"));
  const cfg = gmailConfig();
  try {
    if (!cfg) throw new Error("Gmail não configurado");
    const db = getDb();
    await sendDraft(db, id, (m) => sendGmail(db, cfg, m), { confirmed: formData.get("confirm") === "on" });
    log("info", "email sent via gmail", { draftId: id });
  } catch (e) {
    log("warn", "email send failed", { draftId: id, message: e instanceof Error ? e.message : String(e) });
    redirect(`/compose/${id}?error=${msg(e)}`);
  }
  revalidatePath("/");
  redirect(`/compose/${id}?sent=1`);
}

export async function confirmMailtoAction(formData: FormData) {
  const id = Number(formData.get("id"));
  const extras = formData.getAll("extraIds").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  confirmMailtoSent(getDb(), id, extras);
  revalidatePath("/");
  redirect(`/compose/${id}?sent=1`);
}

export async function contactUpdateAction(formData: FormData) {
  const listingId = Number(formData.get("listingId"));
  const status = z.enum(CONTACT_STATUSES).parse(formData.get("status"));
  addContactUpdate(getDb(), listingId, status, String(formData.get("note") ?? ""));
  revalidatePath(`/listings/${listingId}`);
  revalidatePath("/");
}

export async function disconnectGmailAction() {
  disconnectGmail(getDb());
  revalidatePath("/settings");
}
