import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db/client";
import { listings, photoAssessments, photos } from "@/db/schema";
import { complete, parseJsonObject, type AnthropicOpts, type ContentBlock } from "./anthropic";

export const VISUAL_CRITERIA = ["modernity", "condition", "finishes", "kitchen", "bathroom", "naturalLight", "furniture", "overall"] as const;
export const VISUAL_LABEL: Record<(typeof VISUAL_CRITERIA)[number], string> = {
  modernity: "Modernidade", condition: "Conservação aparente", finishes: "Acabamentos", kitchen: "Cozinha",
  bathroom: "Banheiro", naturalLight: "Luz natural", furniture: "Mobiliário e organização", overall: "Geral",
};

const score = z.number().min(0).max(10).nullable();
export const VisualSchema = z.object({
  scores: z.object(Object.fromEntries(VISUAL_CRITERIA.map((c) => [c, score])) as Record<(typeof VISUAL_CRITERIA)[number], typeof score>),
  looksPromotional: z.boolean(),
  notes: z.string().max(800),
});
export type VisualResult = z.infer<typeof VisualSchema>;

const SYSTEM = `You assess rental apartment photos for a couple choosing where to live. Score each criterion 0-10 based ONLY on what is visible.
Rules:
- If a room is not shown (e.g. no bathroom photo), return null for that criterion. Never guess.
- Do NOT infer the building's construction year from appearance.
- Set looksPromotional=true if photos look like CGI renders, staged show apartments, or generic marketing images rather than the actual unit.
- notes: 2-3 short sentences in Brazilian Portuguese about what drives the scores, mentioning if any photo seems not to belong to the unit.
Reply with JSON only: {"scores":{"modernity":n,"condition":n,"finishes":n,"kitchen":n,"bathroom":n,"naturalLight":n,"furniture":n,"overall":n},"looksPromotional":bool,"notes":"..."}`;

export async function assessPhotos(opts: AnthropicOpts, urls: string[]): Promise<VisualResult & { model: string }> {
  const content: ContentBlock[] = [
    ...urls.slice(0, 12).map((url): ContentBlock => {
      const m = url.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
      return m ? { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } } : { type: "image", source: { type: "url", url } };
    }),
    { type: "text", text: `These are ${Math.min(urls.length, 12)} photos from one rental listing. Assess them.` },
  ];
  const { text, model } = await complete(opts, SYSTEM, content, 800);
  return { ...VisualSchema.parse(parseJsonObject(text)), model };
}

export function latestAssessment(db: DB, listingId: number) {
  return db.select().from(photoAssessments).where(eq(photoAssessments.listingId, listingId)).orderBy(desc(photoAssessments.id)).get() ?? null;
}

/** Mapa listingId → nota geral mais recente (para o ranking). */
export function visualOverallMap(db: DB): Map<number, number | null> {
  const map = new Map<number, number | null>();
  for (const a of db.select().from(photoAssessments).orderBy(photoAssessments.id).all()) map.set(a.listingId, (a.scores.overall as number | null) ?? null);
  return map;
}

/**
 * Analisa apenas fotos com exibição permitida e que não são marcadas como ilustrativas.
 * Imóveis sem fotos elegíveis são pulados (nada é inventado).
 */
export async function analyzeListingPhotos(db: DB, opts: AnthropicOpts, listingId: number) {
  const ps = db.select().from(photos).where(and(eq(photos.listingId, listingId), eq(photos.embedAllowed, true), eq(photos.isIllustrative, false))).orderBy(photos.position).all();
  if (!ps.length) throw new Error("Nenhuma foto com exibição permitida para analisar");
  const r = await assessPhotos(opts, ps.map((p) => p.url));
  return db.insert(photoAssessments).values({
    listingId, provider: "anthropic", model: r.model, scores: r.scores, notes: r.notes,
    looksPromotional: r.looksPromotional || ps.some((p) => p.isModelUnit), photoCount: ps.length,
  }).returning().get();
}

export async function analyzePending(db: DB, opts: AnthropicOpts, limit = 20) {
  const done = new Set(db.select({ id: photoAssessments.listingId }).from(photoAssessments).all().map((r) => r.id));
  const withPhotos = new Set(db.select({ id: photos.listingId }).from(photos).where(eq(photos.embedAllowed, true)).all().map((r) => r.id));
  const todo = db.select().from(listings).where(and(eq(listings.isSample, false))).all().filter((l) => withPhotos.has(l.id) && !done.has(l.id) && l.userStatus !== "discarded").slice(0, limit);
  const results: { id: number; ok: boolean; error?: string }[] = [];
  for (const l of todo) {
    try { await analyzeListingPhotos(db, opts, l.id); results.push({ id: l.id, ok: true }); }
    catch (e) { results.push({ id: l.id, ok: false, error: e instanceof Error ? e.message : String(e) }); }
  }
  return results;
}
