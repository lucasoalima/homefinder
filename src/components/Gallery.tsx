"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, X } from "lucide-react";
import { SafeImg } from "./SafeImg";
import { cn } from "@/lib/format";

export interface GalleryPhoto { id: number; url: string; room: string; isIllustrative: boolean; isModelUnit: boolean }

const ROOM: Record<string, string> = { living: "Sala", kitchen: "Cozinha", bathroom: "Banheiro", bedroom: "Quarto", exterior: "Fachada", other: "Outros" };

/**
 * Galeria do detalhe: deslize horizontal, miniaturas, filtro por cômodo e tela cheia
 * (setas, teclado e gesto de deslizar). Só recebe fotos com exibição permitida.
 */
export function Gallery({ photos, hiddenCount, originalUrl }: { photos: GalleryPhoto[]; hiddenCount: number; originalUrl: string | null }) {
  const [room, setRoom] = useState<string>("all");
  const [open, setOpen] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  const rooms = [...new Set(photos.map((p) => p.room).filter((r) => ROOM[r]))];
  const shown = room === "all" ? photos : photos.filter((p) => p.room === room);

  const go = useCallback((d: number) => setOpen((i) => (i === null ? i : (i + d + shown.length) % shown.length)), [shown.length]);
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, go]);

  const scrollTo = (i: number) => strip.current?.children[i]?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });

  if (!photos.length) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-photo bg-line/40 text-muted sm:h-96">
        <ImageOff className="h-6 w-6" aria-hidden />
        <p className="px-6 text-center text-sm">{hiddenCount ? `${hiddenCount} fotos coletadas — exibição desligada para esta fonte` : "Nenhuma foto coletada"}</p>
        {originalUrl && (
          <a href={originalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-bay">
            Ver galeria original <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        )}
      </div>
    );
  }

  const badge = (p: GalleryPhoto) => (
    <span className="absolute bottom-2 left-2 flex gap-1 text-[11px] font-medium">
      {ROOM[p.room] && <span className="rounded bg-black/55 px-1.5 py-0.5 text-white">{ROOM[p.room]}</span>}
      {p.isModelUnit && <span className="rounded bg-gorse px-1.5 py-0.5 text-black">Unidade-modelo</span>}
      {p.isIllustrative && <span className="rounded bg-gorse px-1.5 py-0.5 text-black">Ilustrativa</span>}
    </span>
  );

  return (
    <div>
      {rooms.length > 1 && (
        <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto">
          {["all", ...rooms].map((r) => (
            <button key={r} onClick={() => setRoom(r)} className={cn("h-8 shrink-0 rounded-full border px-3 text-sm", room === r ? "border-ink bg-ink text-bg" : "border-line bg-card")}>
              {r === "all" ? `Todas (${photos.length})` : ROOM[r]}
            </button>
          ))}
        </div>
      )}
      <div ref={strip} className="no-scrollbar flex h-64 snap-x snap-mandatory gap-2 overflow-x-auto rounded-photo sm:h-96" aria-label="Fotos do imóvel">
        {shown.map((p, i) => (
          <button key={p.id} onClick={() => setOpen(i)} className="relative h-full w-[88%] shrink-0 snap-center overflow-hidden rounded-photo bg-line/40 sm:w-[72%]" aria-label={`Ampliar foto ${i + 1}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <SafeImg src={p.url} loading={i < 2 ? "eager" : "lazy"} className="h-full w-full object-cover" />
            {badge(p)}
          </button>
        ))}
      </div>
      {shown.length > 1 && (
        <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
          {shown.map((p, i) => (
            <button key={p.id} onClick={() => scrollTo(i)} className="h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-line/40" aria-label={`Ir para foto ${i + 1}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <SafeImg src={p.url} loading="lazy" className="h-full w-full object-cover" compact />
            </button>
          ))}
        </div>
      )}

      {open !== null && shown[open] && (
        <div
          role="dialog" aria-modal="true" aria-label="Foto ampliada"
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/95"
          onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
          onTouchEnd={(e) => { if (touchX.current === null) return; const dx = e.changedTouches[0].clientX - touchX.current; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); touchX.current = null; }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <SafeImg key={shown[open].url} src={shown[open].url} className="max-h-full max-w-full object-contain" />
          {badge(shown[open])}
          <p className="absolute left-0 right-0 top-[max(env(safe-area-inset-top),1rem)] text-center text-sm text-white/80">{open + 1} / {shown.length}</p>
          <button onClick={() => setOpen(null)} className="absolute right-3 top-[max(env(safe-area-inset-top),0.75rem)] rounded-full bg-white/15 p-2 text-white" aria-label="Fechar"><X className="h-5 w-5" /></button>
          {shown.length > 1 && (
            <>
              <button onClick={() => go(-1)} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white" aria-label="Anterior"><ChevronLeft className="h-6 w-6" /></button>
              <button onClick={() => go(1)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white" aria-label="Próxima"><ChevronRight className="h-6 w-6" /></button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
