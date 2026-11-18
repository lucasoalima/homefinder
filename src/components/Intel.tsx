import type { Score } from "@/domain/ranking";
import { CRITERION_LABEL } from "@/domain/ranking";
import { cn } from "@/lib/format";

export function ScoreBadge({ score }: { score: Score }) {
  const tone = score.total >= 70 ? "text-moss bg-moss/10" : score.total >= 50 ? "text-bay bg-bay/10" : "text-muted bg-line/50";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", tone)} title={`Baseado em ${score.known} de ${score.outOf} critérios com dados`}>
      Adequação {score.total}
      <span className="font-normal opacity-80">· {score.known}/{score.outOf}</span>
    </span>
  );
}

export function ScoreBreakdown({ score }: { score: Score }) {
  return (
    <div className="rounded-2xl bg-card p-4 ring-1 ring-line">
      <div className="flex items-baseline justify-between">
        <p className="font-display text-[34px] font-bold leading-none">{score.total}<span className="text-base font-normal text-muted">/100</span></p>
        <p className="text-sm text-muted">{score.known} de {score.outOf} critérios com dados</p>
      </div>
      <ul className="mt-4 space-y-3">
        {score.parts.filter((p) => p.weight > 0).map((p) => (
          <li key={p.criterion}>
            <div className="flex justify-between gap-3 text-sm">
              <span className="font-medium">{CRITERION_LABEL[p.criterion]} <span className="font-normal text-muted">· peso {p.weight}</span></span>
              <span className={p.score === null ? "text-gorse" : "text-muted"}>{p.score === null ? "sem dado (neutro)" : `${Math.round(p.score * 100)}`}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line/60">
              <div className={cn("h-full rounded-full", p.score === null ? "bg-gorse/40" : "bg-bay")} style={{ width: `${Math.round((p.score ?? 0.5) * 100)}%` }} />
            </div>
            <p className="mt-0.5 text-xs text-muted">{p.reason}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Histórico de preço em SVG puro (renderizado no servidor). */
export function PriceHistory({ points }: { points: { at: string; price: number }[] }) {
  if (points.length < 2) {
    return <p className="text-sm text-muted">{points.length ? `Sem mudanças de preço desde ${new Date(points[0].at).toLocaleDateString("pt-BR")} (€${points[0].price.toLocaleString("pt-BR")}).` : "Sem histórico de preço."}</p>;
  }
  const W = 320, H = 90, P = 8;
  const t = points.map((p) => new Date(p.at).getTime());
  const prices = points.map((p) => p.price);
  const [t0, t1] = [Math.min(...t), Math.max(...t, Date.now())];
  const [p0, p1] = [Math.min(...prices) - 50, Math.max(...prices) + 50];
  const x = (v: number) => P + ((v - t0) / (t1 - t0 || 1)) * (W - 2 * P);
  const y = (v: number) => H - P - ((v - p0) / (p1 - p0 || 1)) * (H - 2 * P);
  let d = "";
  points.forEach((p, i) => {
    const px = x(t[i]), py = y(p.price);
    d += i === 0 ? `M${px},${py}` : `H${px}V${py}`;
  });
  d += `H${x(Date.now())}`;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Histórico de preço">
        <path d={d} fill="none" stroke="rgb(var(--bay))" strokeWidth="2" />
        {points.map((p, i) => <circle key={i} cx={x(t[i])} cy={y(p.price)} r="3" fill="rgb(var(--bay))" />)}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
        {points.map((p, i) => <span key={i}>{new Date(p.at).toLocaleDateString("pt-BR")}: €{p.price.toLocaleString("pt-BR")}</span>)}
      </figcaption>
    </figure>
  );
}
