"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { anthropicFromEnv } from "@/ai/anthropic";
import { applyReply, saveReply } from "@/ai/replies";
import { analyzeListingPhotos } from "@/ai/vision";
import { CRITERIA, WeightsSchema } from "@/domain/ranking";
import { setWeights } from "@/lib/settings";
import { notifiersFromEnv } from "@/notify/channels";
import { runNotifications } from "@/notify/digest";

const err = (e: unknown) => encodeURIComponent(e instanceof Error ? e.message : String(e));

export async function analyzePhotosAction(formData: FormData) {
  const id = Number(formData.get("listingId"));
  const ai = anthropicFromEnv();
  try {
    if (!ai) throw new Error("ANTHROPIC_API_KEY não configurada");
    await analyzeListingPhotos(getDb(), ai, id);
  } catch (e) { redirect(`/listings/${id}?error=${err(e)}#visual`); }
  revalidatePath("/");
  redirect(`/listings/${id}#visual`);
}

export async function saveReplyAction(formData: FormData) {
  const id = Number(formData.get("listingId"));
  try { await saveReply(getDb(), id, String(formData.get("body") ?? ""), anthropicFromEnv()); }
  catch (e) { redirect(`/listings/${id}?error=${err(e)}#respostas`); }
  revalidatePath(`/listings/${id}`);
  redirect(`/listings/${id}#respostas`);
}

export async function applyReplyAction(formData: FormData) {
  const id = Number(formData.get("listingId"));
  applyReply(getDb(), Number(formData.get("replyId")));
  revalidatePath("/");
  redirect(`/listings/${id}#respostas`);
}

export async function saveWeightsAction(formData: FormData) {
  const parsed = WeightsSchema.safeParse(Object.fromEntries(CRITERIA.map((c) => [c, formData.get(c)])));
  if (!parsed.success) redirect("/settings?error=Pesos%20inv%C3%A1lidos");
  setWeights(getDb(), parsed.data);
  revalidatePath("/");
  redirect("/settings?weights=1");
}

export async function testNotifyAction() {
  const notifiers = notifiersFromEnv();
  if (!notifiers.length) redirect("/settings?error=Nenhum%20canal%20de%20notifica%C3%A7%C3%A3o%20configurado");
  const errors: string[] = [];
  for (const n of notifiers) await n.send("HomeFinder: teste", "Teste de notificação do HomeFinder. Se você recebeu isto, os avisos estão funcionando.").catch((e) => errors.push(`${n.name}: ${e.message}`));
  redirect(errors.length ? `/settings?error=${encodeURIComponent(errors.join("; "))}` : "/settings?notified=1");
}

export async function notifyNowAction() {
  await runNotifications(getDb(), notifiersFromEnv());
  redirect("/changes");
}
