import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { getDb } from "@/db/client";
import { sourceRuns, sources } from "@/db/schema";
import { getSourceConfig, SOURCE_CONFIGS } from "@/collect/sources.config";
import { runningSources } from "@/collect/service";
import { cn } from "@/lib/format";
import { collectAction, toggleEnabledAction, togglePhotosAction } from "./actions";

export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { student: "Estudantes", portal: "Portal", aggregator: "Agregador", agency: "Imobiliária", sample: "Exemplo" };
const tone = (status: string | null) =>
  !status ? "text-muted" : status.startsWith("ok") ? "text-moss" : status.startsWith("partial") ? "text-gorse" : status.startsWith("skipped") ? "text-muted" : "text-rust";

export default async function SourcesPage() {
  const db = getDb();
  const ORDER = ["portal", "aggregator", "student", "agency"];
  const rows = db.select().from(sources).all().filter((s) => s.kind !== "sample")
    .sort((a, b) => (a.key === "daft" ? -1 : b.key === "daft" ? 1 : ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)));
  const running = new Set(runningSources());
  const configured = rows.filter((s) => getSourceConfig(s.key).searchUrls.length);
  const pending = rows.filter((s) => !getSourceConfig(s.key).searchUrls.length);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)]">
      <Link href="/" className="inline-flex h-10 items-center gap-1 text-[15px] font-medium text-bay"><ArrowLeft className="h-4 w-4" aria-hidden /> Imóveis</Link>
      <div className="mt-2 flex items-end justify-between gap-4">
        <h1 className="font-display text-[30px] font-bold leading-none tracking-tight">Fontes</h1>
        <form action={collectAction}>
          <button className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-medium text-bg">
            <RefreshCw className={cn("h-4 w-4", running.size > 0 && "animate-spin")} aria-hidden /> Atualizar todas
          </button>
        </form>
      </div>
      <p className="mt-2 text-sm text-muted">
        Cada fonte tenta HTTP direto, depois Firecrawl, depois um navegador real, e registra exatamente o que aconteceu.
        {running.size > 0 && ` Coletando agora: ${[...running].join(", ")}. Recarregue para ver o resultado.`}
      </p>

      <ul className="mt-6 space-y-3">
        {configured.map((s) => {
          const cfg = SOURCE_CONFIGS[s.key];
          const runs = db.select().from(sourceRuns).where(eq(sourceRuns.sourceId, s.id)).orderBy(desc(sourceRuns.id)).limit(3).all();
          return (
            <li key={s.id} className="rounded-2xl bg-card p-4 ring-1 ring-line">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{s.name} <span className="text-sm font-normal text-muted">· {KIND[s.kind]}</span></p>
                  <p className="text-xs text-muted">Métodos: {cfg.methods.join(" → ")} · {cfg.searchUrls.length} busca(s){cfg.urlsVerified ? "" : " · URLs a validar"}</p>
                </div>
                <form action={collectAction}>
                  <input type="hidden" name="key" value={s.key} />
                  <button disabled={running.has(s.key)} className="h-9 rounded-full border border-line px-3 text-sm font-medium disabled:opacity-50">
                    {running.has(s.key) ? "Coletando…" : "Coletar"}
                  </button>
                </form>
              </div>
              <p className={cn("mt-2 text-sm", tone(s.lastRunStatus))}>
                {s.lastRunStatus ?? "Ainda não executada"}
                {s.lastRunAt && <span className="text-muted"> · {new Date(s.lastRunAt).toLocaleString("pt-BR")}</span>}
              </p>
              {runs[0]?.errors && runs[0].errors.length > 0 && (
                <details className="mt-2 text-xs text-muted">
                  <summary className="cursor-pointer">Detalhes da última execução ({runs[0].errors.length})</summary>
                  <ul className="mt-1 space-y-1 break-all">{runs[0].errors.slice(0, 12).map((e, i) => <li key={i}>{e}</li>)}</ul>
                </details>
              )}
              <form action={toggleEnabledAction} className="mt-3">
                <input type="hidden" name="id" value={s.id} />
                <input type="hidden" name="value" value={s.enabled ? "0" : "1"} />
                <button className="text-sm font-medium text-bay underline-offset-2 hover:underline">
                  {s.enabled ? "Incluída em “Buscar imóveis” — tirar" : "Fora de “Buscar imóveis” — incluir"}
                </button>
              </form>
              <form action={togglePhotosAction} className="mt-1">
                <input type="hidden" name="id" value={s.id} />
                <input type="hidden" name="value" value={s.allowPhotoEmbed ? "0" : "1"} />
                <button className="text-sm text-bay underline-offset-2 hover:underline">
                  {s.allowPhotoEmbed ? "Fotos exibidas no app — desligar" : "Exibir fotos desta fonte no app"}
                </button>
              </form>
            </li>
          );
        })}
      </ul>

      <h2 className="mt-10 font-display text-lg font-semibold">Ainda sem URL de busca</h2>
      <p className="text-sm text-muted">Rode <code>npm run probe</code>: para as imobiliárias com domínio conhecido ele sugere a página de aluguel.</p>
      <ul className="mt-3 divide-y divide-line rounded-2xl bg-card px-4 ring-1 ring-line">
        {pending.map((s) => (
          <li key={s.id} className="flex justify-between gap-3 py-2.5 text-sm">
            <span>{s.name}</span>
            <span className="text-right text-muted">{SOURCE_CONFIGS[s.key]?.notes ?? KIND[s.kind]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
