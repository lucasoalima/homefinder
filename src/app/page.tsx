import Link from "next/link";
import { Search, SlidersHorizontal, Map as MapIcon, RefreshCw } from "lucide-react";
import { getDb } from "@/db/client";
import { sources as sourcesTable } from "@/db/schema";
import { applyFilters, filtersToQuery, parseFilters, type Filters } from "@/domain/filters";
import { countNewSinceAck, listAllListings, listNeighbourhoods, photosByListing } from "@/lib/repo";
import { ListingCard } from "@/components/ListingCard";
import { FilterForm } from "@/components/FilterForm";
import { markAllSeen } from "./actions";
import { startSearchAction } from "./search/actions";
import { runningSources } from "@/collect/service";
import { cn, eur } from "@/lib/format";
import { ListingsMap, type MapPoint } from "@/components/ListingsMap";
import { getSchoolLocation } from "@/geo/enrich";
import { getWeights } from "@/lib/settings";
import { visualOverallMap } from "@/ai/vision";

export const dynamic = "force-dynamic";

type SP = Promise<Record<string, string | string[] | undefined>>;

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-sm font-medium",
        active ? "border-ink bg-ink text-bg" : "border-line bg-card",
      )}
    >
      {children}
    </Link>
  );
}

export default async function Home({ searchParams }: { searchParams: SP }) {
  const f = parseFilters(await searchParams);
  const db = getDb();
  const all = listAllListings(db);
  const { matches, excluded } = applyFilters(all, f, { weights: getWeights(db), visual: visualOverallMap(db) });
  const photoMap = photosByListing(db);
  const sourceNames = new Map(db.select({ id: sourcesTable.id, name: sourcesTable.name }).from(sourcesTable).all().map((s) => [s.id, s.name]));
  const areas = listNeighbourhoods(db);
  const newCount = countNewSinceAck(db);
  const hasSample = all.some((l) => l.isSample);
  const hasReal = all.some((l) => !l.isSample);
  const running = runningSources();
  const contactedAgencies = new Set(all.filter((l) => l.agencyId && !["not_contacted", "draft_ready"].includes(l.contactStatus)).map((l) => l.agencyId!));
  const school = getSchoolLocation(db);
  const points: MapPoint[] = matches
    .filter((m) => m.listing.lat !== null && m.listing.lng !== null)
    .map((m) => ({ id: m.listing.id, lat: m.listing.lat!, lng: m.listing.lng!, label: eur(m.listing.priceMonthly).replace("Preço a confirmar", "?"), title: m.listing.title, approximate: m.listing.geoStatus === "approximate" }));

  const q = (patch: Partial<Filters>) => "/" + filtersToQuery({ ...f, ...patch });
  const catsOnly = f.pets.length === 1 && f.pets[0] === "two_cats_allowed";

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)] lg:px-8">
      {hasSample && (
        <p className="mb-4 rounded-xl border border-dashed border-gorse/70 px-3 py-2 text-sm text-ink">
          {hasReal ? "Alguns imóveis são exemplos fictícios, marcados no card." : "Só há dados de exemplo fictícios. Toque em “Buscar imóveis” para buscar nos sites agora."}
        </p>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-bold leading-none tracking-tight sm:text-[44px]">Casa perto da escola</h1>
          <p className="mt-2 text-[15px] text-muted">Imóveis inteiros para dois adultos e dois gatos, a partir de 22 fev 2027.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-col sm:items-end">
        <div className="flex gap-2">
          <form action={startSearchAction}>
            <button className="inline-flex h-9 items-center gap-1.5 rounded-full bg-bay px-3.5 text-sm font-medium text-white dark:text-bg">
              <RefreshCw className={cn("h-4 w-4", running.length > 0 && "animate-spin")} aria-hidden />
              {running.length > 0 ? "Ver busca em andamento" : "Buscar imóveis"}
            </button>
          </form>
          <Link href="/changes" className="inline-flex h-9 items-center rounded-full border border-line bg-card px-3 text-sm font-medium">Novidades</Link>
          <Link href="/sources" className="inline-flex h-9 items-center rounded-full border border-line bg-card px-3 text-sm font-medium">Fontes</Link>
          <Link href="/settings" className="inline-flex h-9 items-center rounded-full border border-line bg-card px-3 text-sm font-medium">Ajustes</Link>
        </div>
        {newCount > 0 && (
          <form action={markAllSeen}>
            <button className="shrink-0 whitespace-nowrap rounded-full bg-bay/10 px-3 py-1.5 text-sm font-medium text-bay" title="Marcar como vistos">
              {newCount} {newCount === 1 ? "novo" : "novos"}
            </button>
          </form>
        )}
        </div>
      </header>

      <form method="get" action="/" className="relative mt-5" role="search">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden />
        <input
          name="q"
          defaultValue={f.q}
          placeholder="Rua, empreendimento, Eircode ou bairro"
          className="h-12 w-full rounded-2xl border border-line bg-card pl-11 pr-4 text-[16px]"
          aria-label="Pesquisar"
        />
        {Object.entries({ ...f, q: undefined })
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => {
            const def = (parseFilters({}) as Record<string, unknown>)[k];
            if (JSON.stringify(v) === JSON.stringify(def)) return null;
            return <input key={k} type="hidden" name={k} value={Array.isArray(v) ? v.join(",") : v === true ? "1" : String(v)} />;
          })}
      </form>

      <nav className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Filtros rápidos">
        <Chip href={q({ view: "active" })} active={f.view === "active"}>Todos</Chip>
        <Chip href={q({ view: f.view === "favorites" ? "active" : "favorites" })} active={f.view === "favorites"}>Favoritos</Chip>
        <Chip href={q({ pets: catsOnly ? undefined : ["two_cats_allowed"] })} active={catsOnly}>Dois gatos ok</Chip>
        <Chip href={q({ maxPrice: f.maxPrice === 1800 ? 2200 : 1800 })} active={f.maxPrice === 1800}>Abaixo de €1.800</Chip>
        <Chip href={q({ finance: f.finance === "compatible" ? "not_incompatible" : "compatible" })} active={f.finance === "compatible"}>Sem emprego/fiador ok</Chip>
        <Chip href={q({ furnished: f.furnished === "yes" ? "any" : "yes" })} active={f.furnished === "yes"}>Mobiliado</Chip>
        <Chip href={q({ view: f.view === "discarded" ? "active" : "discarded" })} active={f.view === "discarded"}>Descartados</Chip>
      </nav>

      <details className="mt-3 rounded-2xl bg-card ring-1 ring-line lg:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[15px] font-medium">
          <SlidersHorizontal className="h-4 w-4" aria-hidden /> Todos os filtros
        </summary>
        <div className="px-4 pb-4"><FilterForm f={f} areas={areas} /></div>
      </details>

      <div className="mt-6 lg:grid lg:grid-cols-[300px_1fr] lg:gap-8">
        <aside className="hidden lg:block">
          <div className="sticky top-6 space-y-4">
            <div className="rounded-2xl bg-card p-4 ring-1 ring-line"><FilterForm f={f} areas={areas} /></div>
            {school && (
              <div className="flex items-start gap-2 rounded-2xl bg-card p-4 text-sm text-muted ring-1 ring-line">
                <MapIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                Trajetos calculados até a English Path, segunda-feira às 8h15.
              </div>
            )}
          </div>
        </aside>

        <main>
          <p className="mb-3 text-sm text-muted" aria-live="polite">
            {matches.length} {matches.length === 1 ? "imóvel" : "imóveis"}
            {f.showExcluded && excluded.length > 0 && ` · ${excluded.length} excluídos abaixo`}
          </p>
          <div className="mb-3 inline-flex rounded-full bg-card p-1 ring-1 ring-line" role="tablist" aria-label="Exibição">
            <Link href={q({ display: "list" })} role="tab" aria-selected={f.display === "list"} className={cn("rounded-full px-4 py-1.5 text-sm font-medium", f.display === "list" ? "bg-ink text-bg" : "text-muted")}>Lista</Link>
            <Link href={q({ display: "map" })} role="tab" aria-selected={f.display === "map"} className={cn("rounded-full px-4 py-1.5 text-sm font-medium", f.display === "map" ? "bg-ink text-bg" : "text-muted")}>Mapa</Link>
          </div>
          {f.display === "map" ? (
            <div>
              <ListingsMap points={points} school={school ? { lat: school.lat, lng: school.lng } : null} />
              <p className="mt-2 text-sm text-muted">
                {points.length} no mapa{matches.length - points.length > 0 && ` · ${matches.length - points.length} sem localização verificada`}
                {!school && " · escola ainda não geocodificada (roda junto com a próxima coleta)"}
                {points.some((p) => p.approximate) && " · borda tracejada = localização aproximada"}
              </p>
            </div>
          ) : matches.length === 0 ? (
            <div className="rounded-2xl bg-card p-6 text-center ring-1 ring-line">
              <p className="font-medium">Nenhum imóvel com esses filtros.</p>
              <p className="mt-1 text-sm text-muted">Aumente o teto de aluguel ou inclua “Pets não informado”.</p>
              <Link href="/" className="mt-3 inline-block text-sm font-medium text-bay">Limpar filtros</Link>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {matches.map((m) => <ListingCard key={m.listing.id} item={m} photos={photoMap.get(m.listing.id) ?? []} agencyContacted={!!m.listing.agencyId && contactedAgencies.has(m.listing.agencyId)} sourceName={m.listing.sourceId ? sourceNames.get(m.listing.sourceId) : null} school={school} />)}
            </div>
          )}

          {f.showExcluded && excluded.length > 0 && (
            <section className="mt-10">
              <h2 className="font-display text-xl font-semibold">Excluídos pelas regras</h2>
              <p className="mb-3 text-sm text-muted">Não atendem a um critério confirmado do anúncio.</p>
              <div className="grid gap-4 opacity-80 sm:grid-cols-2">
                {excluded.map((m) => <ListingCard key={m.listing.id} item={m} photos={photoMap.get(m.listing.id) ?? []} sourceName={m.listing.sourceId ? sourceNames.get(m.listing.sourceId) : null} school={school} />)}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
