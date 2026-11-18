import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import { appState } from "@/db/schema";
import { DEFAULT_WEIGHTS, WeightsSchema, type Weights } from "@/domain/ranking";

const KEY = "ranking_weights";

export function getWeights(db: DB): Weights {
  const row = db.select().from(appState).where(eq(appState.key, KEY)).get();
  const parsed = row ? WeightsSchema.safeParse(JSON.parse(row.value)) : null;
  return parsed?.success ? parsed.data : DEFAULT_WEIGHTS;
}

export function setWeights(db: DB, w: Weights) {
  const v = JSON.stringify(WeightsSchema.parse(w));
  db.insert(appState).values({ key: KEY, value: v }).onConflictDoUpdate({ target: appState.key, set: { value: v } }).run();
}
