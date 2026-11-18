import Link from "next/link";
import { eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { getDb } from "@/db/client";
import { appState } from "@/db/schema";
import { collectChanges, notifyCursor, type DigestKind } from "@/notify/digest";
import { cn, eur } from "@/lib/format";

export const dynamic = "force-dynamic";

const LABEL: Record<DigestKind, string> = { new: "Novo", price_down: "Preço caiu", price_up: "Preço subiu", availability: "Disponibilidade", policy: "Pets", removed: "Saiu do ar" };
const TONE: Record<DigestKind, string> = { new: "bg-bay/10 text-bay", price_down: "bg-moss/10 text-moss", price_up: "bg-rust/10 text-rust", availability: "bg-gorse/10 text-gorse", policy: "bg-gorse/10 text-gorse", removed: "bg-line/60 text-muted" };

export default async function ChangesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const db = getDb();
  const ack = db.select().from(appState).where(eq(appState.key, "new_listings_acknowledged_at")).get()?.value;
  const ranges = {
    visit: { label: "Desde minha última visita", since: ack ?? new Date(Date.now() - 7 * 86_400_000).toISOString() },
    day: { label: "24 h", since: new Date(Date.now() - 86_400_000).toISOString() },
    week: { label: "7 dias", since: new Date(Date.now() - 7 * 86_400_000).toISOString() },
    month: { label: "30 dias", since: new Date(Date.now() - 30 * 86_400_000).toISOString() },
  } as const;
  const key = (sp.range as keyof typeof ranges) in ranges ? (sp.range as keyof typeof ranges) : "week";
  const items = collectChanges(db, ranges[key].since).sort((a, b) => b.at.localeCompare(a.at));
  const cursor = notifyCursor(db);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)]">
      <Link href="/" className="inline-flex h-10 items-center gap-1 text-[15px] font-medium text-bay"><ArrowLeft className="h-4 w-4" aria-hidden /> Imóveis</Link>
      <h1 className="mt-2 font-display text-[30px] font-bold tracking-tight">Novidades</h1>
      <p className="mt-1 text-sm text-muted">Anúncios novos que passam nos critérios, mudanças de preço e disponibilidade, e o que saiu do ar entre favoritos e contatados.</p>
      <nav className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4">
        {(Object.keys(ranges) as (keyof typeof ranges)[]).map((k) => (
          <Link key={k} href={`/changes?range=${k}`} className={cn("inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium", k === key ? "border-ink bg-ink text-bg" : "border-line bg-card")}>{ranges[k].label}</Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <p className="mt-6 rounded-2xl bg-card p-6 text-center text-sm text-muted ring-1 ring-line">Nada de novo neste período. A próxima busca pode trazer novidades.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-2xl bg-card ring-1 ring-line">
          {items.map((i, idx) => (
            <li key={idx}>
              <Link href={`/listings/${i.listing.id}`} className="flex items-start gap-3 px-4 py-3">
                <span className={cn("mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", TONE[i.kind])}>{LABEL[i.kind]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{i.listing.title.replace(/^\[[^\]]+\]\s*/, "")}</span>
                  <span className="block text-sm text-muted">{eur(i.listing.priceMonthly)}{i.listing.neighbourhood ? ` · ${i.listing.neighbourhood}` : ""}{i.kind !== "new" ? ` · ${i.detail}` : ""}</span>
                </span>
                <time className="shrink-0 text-xs text-muted">{new Date(i.at).toLocaleDateString("pt-BR")}</time>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {cursor && <p className="mt-3 text-xs text-muted">Último aviso enviado cobre até {new Date(cursor).toLocaleString("pt-BR")}.</p>}
    </div>
  );
}
