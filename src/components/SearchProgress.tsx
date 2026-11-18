"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CircleCheck, CircleX, Loader2, Clock3, ShieldAlert, ImageOff, ExternalLink } from "lucide-react";
import type { JobView } from "@/collect/jobs";
import { cn } from "@/lib/format";
import { SafeImg } from "./SafeImg";

const STATUS: Record<string, { label: string; tone: string }> = {
  queued: { label: "Na fila", tone: "text-muted" },
  running: { label: "Buscando", tone: "text-bay" },
  ok: { label: "Concluída", tone: "text-moss" },
  partial: { label: "Concluída com avisos", tone: "text-gorse" },
  blocked: { label: "Bloqueada", tone: "text-rust" },
  failed: { label: "Falhou", tone: "text-rust" },
  skipped: { label: "Pulada", tone: "text-muted" },
};

function Icon({ s }: { s: string }) {
  const c = "h-5 w-5 shrink-0";
  if (s === "running") return <Loader2 className={cn(c, "animate-spin text-bay")} aria-hidden />;
  if (s === "queued") return <Clock3 className={cn(c, "text-muted")} aria-hidden />;
  if (s === "ok") return <CircleCheck className={cn(c, "text-moss")} aria-hidden />;
  if (s === "partial") return <ShieldAlert className={cn(c, "text-gorse")} aria-hidden />;
  return <CircleX className={cn(c, "text-rust")} aria-hidden />;
}

/** Acompanha a busca: progresso por fonte e imóveis aparecendo conforme são gravados (atualiza a cada 2 s). */
export function SearchProgress({ initial }: { initial: JobView }) {
  const [v, setV] = useState(initial);
  const [onlyEligible, setOnlyEligible] = useState(true);
  useEffect(() => {
    if (v.job.status !== "running") return;
    const t = setInterval(async () => {
      try {
        const r = await fetch(`/api/search/${v.job.id}`, { cache: "no-store" });
        if (r.ok) setV(await r.json());
      } catch { /* tenta de novo no próximo ciclo */ }
    }, 2000);
    return () => clearInterval(t);
  }, [v.job.id, v.job.status]);

  const running = v.job.status === "running";
  const shown = onlyEligible ? v.results.filter((r) => r.eligible) : v.results;
  const eligibleCount = v.results.filter((r) => r.eligible).length;

  return (
    <div>
      <p className="text-[15px]" aria-live="polite">
        {running ? "Buscando nos sites agora. Os imóveis aparecem abaixo conforme são encontrados."
          : v.job.status === "failed" ? (v.job.message ?? "A busca foi interrompida.") + " Use “Buscar imóveis” para buscar de novo."
          : `Busca concluída em ${new Date(v.job.finishedAt ?? v.job.startedAt).toLocaleTimeString("pt-BR")}.`}
      </p>

      <ul className="mt-4 space-y-2">
        {v.sources.map((s) => (
          <li key={s.id} className="rounded-2xl bg-card p-4 ring-1 ring-line">
            <div className="flex items-start gap-3">
              <Icon s={s.status} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{s.name} <span className={cn("text-sm font-normal", STATUS[s.status]?.tone)}>· {STATUS[s.status]?.label}</span></p>
                {s.phase && <p className="text-sm text-muted">{s.phase}</p>}
                <p className="mt-1 text-sm text-muted">
                  {s.found} anúncios lidos · {s.created} novos{s.updated ? ` · ${s.updated} atualizados` : ""}
                  {s.detailsTotal > 0 && ` · detalhes ${s.detailsDone}/${s.detailsTotal}`}
                  {s.method && ` · via ${s.method}`}
                </p>
                {s.detailsTotal > 0 && s.status === "running" && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line/60"><div className="h-full bg-bay" style={{ width: `${Math.round((s.detailsDone / s.detailsTotal) * 100)}%` }} /></div>
                )}
                {s.message && !running && <p className="mt-1 break-words text-xs text-muted">{s.message}</p>}
              </div>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">{eligibleCount} dentro dos critérios <span className="text-base font-normal text-muted">de {v.results.length} encontrados</span></h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyEligible} onChange={(e) => setOnlyEligible(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--bay))]" />
          Só os que cabem nos critérios
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-card p-6 text-center text-sm text-muted ring-1 ring-line">{running ? "Aguardando os primeiros resultados…" : "Nenhum imóvel nesta busca."}</p>
      ) : (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {shown.map((r) => (
            <li key={r.id} className={cn("flex gap-3 rounded-2xl bg-card p-3 ring-1 ring-line", !r.eligible && "opacity-60")}>
              <div className="h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-line/40">
                {r.photo
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <SafeImg src={r.photo} className="h-full w-full object-cover" loading="lazy" compact />
                  : <div className="flex h-full items-center justify-center text-muted"><ImageOff className="h-5 w-5" aria-hidden /></div>}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg font-semibold leading-tight">{r.price ? `€${r.price.toLocaleString("pt-BR")}` : "Preço a confirmar"}<span className="text-sm font-normal text-muted">/mês</span>
                  {r.isNew && <span className="ml-2 rounded-full bg-bay/10 px-2 py-0.5 align-middle text-xs font-medium text-bay">novo</span>}</p>
                <Link href={`/listings/${r.id}`} className="block truncate text-[15px] font-medium hover:underline">{r.title}</Link>
                <p className="flex items-center gap-2 text-sm text-muted">
                  {r.neighbourhood ?? "—"}{r.bedrooms !== null && ` · ${r.bedrooms === 0 ? "studio" : `${r.bedrooms} qto`}`}
                  {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-bay">Daft <ExternalLink className="h-3 w-3" aria-hidden /></a>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
