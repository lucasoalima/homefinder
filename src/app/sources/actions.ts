"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { sources } from "@/db/schema";
import { collectableKeys, startCollection } from "@/collect/service";

export async function collectAction(formData: FormData) {
  const key = z.string().max(60).optional().parse(formData.get("key") ?? undefined);
  const keys = key ? [key].filter((k) => collectableKeys().includes(k)) : collectableKeys();
  if (!keys.length) redirect("/sources");
  redirect(`/search/${startCollection(keys)}`);
}

export async function togglePhotosAction(formData: FormData) {
  const id = z.coerce.number().int().positive().parse(formData.get("id"));
  const value = formData.get("value") === "1";
  getDb().update(sources).set({ allowPhotoEmbed: value }).where(eq(sources.id, id)).run();
  revalidatePath("/sources");
}

export async function toggleEnabledAction(formData: FormData) {
  const id = z.coerce.number().int().positive().parse(formData.get("id"));
  getDb().update(sources).set({ enabled: formData.get("value") === "1" }).where(eq(sources.id, id)).run();
  revalidatePath("/sources");
}
