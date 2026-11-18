"use server";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { cachePhotosFor } from "@/photos/service";

/** "Baixar fotos": guarda agora as fotos de um anúncio (~1 crédito Firecrawl a cada 12 fotos). */
export async function cachePhotosAction(form: FormData) {
  const id = Number(form.get("listingId"));
  if (!Number.isFinite(id)) return;
  await cachePhotosFor(getDb(), [id], { creditLimit: 5 });
  revalidatePath(`/listings/${id}`);
}
