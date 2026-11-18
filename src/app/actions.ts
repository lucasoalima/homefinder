"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db/client";
import { acknowledgeNew, setUserStatus } from "@/lib/repo";
import { log } from "@/lib/log";

const StatusInput = z.object({
  id: z.coerce.number().int().positive(),
  status: z.enum(["none", "favorite", "discarded"]),
});

export async function updateUserStatus(formData: FormData) {
  const parsed = StatusInput.safeParse({ id: formData.get("id"), status: formData.get("status") });
  if (!parsed.success) {
    log("warn", "invalid status update", { issues: parsed.error.issues.length });
    return;
  }
  const ok = setUserStatus(getDb(), parsed.data.id, parsed.data.status);
  log(ok ? "info" : "warn", "user status updated", { ...parsed.data, ok });
  revalidatePath("/");
  revalidatePath(`/listings/${parsed.data.id}`);
}

export async function markAllSeen() {
  acknowledgeNew(getDb());
  revalidatePath("/");
}
