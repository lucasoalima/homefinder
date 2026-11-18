import { eq, gt, inArray } from "drizzle-orm";
import type { DB } from "@/db/client";
import { appState, listingChanges, listings, type Listing } from "@/db/schema";
import { evaluateEligibility } from "@/domain/eligibility";
import { assessFinancialViability, parseFinancialRequirements } from "@/domain/financial";

export type DigestKind = "new" | "price_down" | "price_up" | "availability" | "policy" | "removed";
export interface DigestItem { kind: DigestKind; listing: Listing; detail: string; at: string }

const eur = (v: string | null) => (v ? `€${Number(v).toLocaleString("pt-BR")}` : "?");

function relevant(l: Listing) {
  if (l.isSample || l.duplicateOfId || l.userStatus === "discarded") return false;
  return evaluateEligibility(l).eligible && assessFinancialViability(parseFinancialRequirements(l.financialRequirements)).viability !== "incompatible";
}
const watched = (l: Listing) => l.userStatus === "favorite" || !["not_contacted", "discarded"].includes(l.contactStatus);

/** Alterações desde `since`, filtradas para o que interessa ao casal. */
export function collectChanges(db: DB, since: string): DigestItem[] {
  const ch = db.select().from(listingChanges).where(gt(listingChanges.changedAt, since)).all();
  if (!ch.length) return [];
  const ls = new Map(db.select().from(listings).where(inArray(listings.id, [...new Set(ch.map((c) => c.listingId))])).all().map((l) => [l.id, l]));
  const out: DigestItem[] = [];
  for (const c of ch) {
    const l = ls.get(c.listingId);
    if (!l || l.isSample || l.duplicateOfId) continue;
    if (c.kind === "new" && relevant(l)) out.push({ kind: "new", listing: l, detail: "Novo anúncio", at: c.changedAt });
    else if (c.kind === "price" && (relevant(l) || watched(l))) {
      const down = Number(c.newValue) < Number(c.oldValue);
      out.push({ kind: down ? "price_down" : "price_up", listing: l, detail: `Preço ${eur(c.oldValue)} → ${eur(c.newValue)}`, at: c.changedAt });
    } else if (c.kind === "availability" && (relevant(l) || watched(l))) out.push({ kind: "availability", listing: l, detail: `Disponibilidade: ${c.newValue}`, at: c.changedAt });
    else if (c.kind === "policy" && (relevant(l) || watched(l))) out.push({ kind: "policy", listing: l, detail: `Política de pets: ${c.newValue}`, at: c.changedAt });
    else if (c.kind === "removed" && watched(l)) out.push({ kind: "removed", listing: l, detail: "Anúncio removido ou expirado", at: c.changedAt });
  }
  return out;
}

const HEAD: Record<DigestKind, string> = { new: "🏠 Novos", price_down: "📉 Baixou o preço", price_up: "📈 Subiu o preço", availability: "📅 Disponibilidade", policy: "🐈 Política de pets", removed: "❌ Saíram do ar" };

export function digestText(items: DigestItem[], appUrl: string): string {
  const lines = [`HomeFinder — ${items.length} novidade(s)`];
  for (const kind of Object.keys(HEAD) as DigestKind[]) {
    const group = items.filter((i) => i.kind === kind);
    if (!group.length) continue;
    lines.push("", HEAD[kind]);
    for (const i of group.slice(0, 15)) {
      const l = i.listing;
      const price = l.priceMonthly ? `€${l.priceMonthly.toLocaleString("pt-BR")}` : "preço ?";
      lines.push(`• ${l.title.replace(/^\[[^\]]+\]\s*/, "")} — ${price}${l.neighbourhood ? `, ${l.neighbourhood}` : ""}${l.commuteMinutes ? `, ${l.commuteMinutes} min da escola` : ""}${kind === "new" ? "" : ` — ${i.detail}`}`);
      lines.push(`  ${appUrl}/listings/${l.id}`);
    }
    if (group.length > 15) lines.push(`  …e mais ${group.length - 15}`);
  }
  return lines.join("\n");
}

export interface Notifier { readonly name: string; send(subject: string, text: string): Promise<void> }

const CURSOR = "notify_cursor";
export function notifyCursor(db: DB) {
  return db.select().from(appState).where(eq(appState.key, CURSOR)).get()?.value ?? null;
}

/** Envia o resumo do que mudou desde o último aviso. O cursor só avança se algum canal entregou. */
export async function runNotifications(db: DB, notifiers: Notifier[], opts: { appUrl?: string; now?: string } = {}) {
  const now = opts.now ?? new Date().toISOString();
  const since = notifyCursor(db) ?? new Date(Date.now() - 86_400_000).toISOString();
  const setCursor = () => db.insert(appState).values({ key: CURSOR, value: now }).onConflictDoUpdate({ target: appState.key, set: { value: now } }).run();
  if (!notifiers.length) return { sent: 0, items: 0, errors: [] as string[] };
  const items = collectChanges(db, since).filter((i) => i.at <= now);
  if (!items.length) { setCursor(); return { sent: 0, items: 0, errors: [] }; }
  const text = digestText(items, opts.appUrl ?? process.env.APP_URL ?? "http://localhost:3000");
  const errors: string[] = [];
  let sent = 0;
  for (const n of notifiers) {
    try { await n.send(`HomeFinder: ${items.length} novidade(s)`, text); sent++; }
    catch (e) { errors.push(`${n.name}: ${e instanceof Error ? e.message : e}`); }
  }
  if (sent) setCursor();
  return { sent, items: items.length, errors };
}

