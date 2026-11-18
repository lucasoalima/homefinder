import { ImageOff, ExternalLink } from "lucide-react";
import type { Photo } from "@/db/schema";
import { SafeImg } from "./SafeImg";
import { cn } from "@/lib/format";

const ROOM: Record<Photo["room"], string> = {
  living: "Sala", kitchen: "Cozinha", bathroom: "Banheiro", bedroom: "Quarto",
  exterior: "Fachada", other: "Outro", unknown: "",
};

/**
 * Galeria deslizável (scroll-snap nativo — funciona com o dedo no iPhone, sem JS).
 * Só exibe fotos com embedAllowed; caso contrário mostra placeholder + link para a galeria original.
 * Visualização ampliada, miniaturas e navegação por cômodo chegam na Etapa 3.
 */
export function PhotoStrip({ photos, originalUrl, size = "card" }: { photos: Photo[]; originalUrl: string | null; size?: "card" | "hero" }) {
  const allowed = photos.filter((p) => p.embedAllowed);
  const h = size === "hero" ? "h-64 sm:h-96" : "h-44";

  if (allowed.length === 0) {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 rounded-photo bg-line/40 text-muted", h)}>
        <ImageOff className="h-6 w-6" aria-hidden />
        <p className="px-6 text-center text-sm">
          {photos.length > 0 ? "Fotos sem permissão de exibição aqui" : "Nenhuma foto coletada"}
        </p>
        {originalUrl && !originalUrl.includes("example.invalid") && (
          <a href={originalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-bay underline-offset-2 hover:underline">
            Ver galeria original <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        )}
      </div>
    );
  }

  return (
    <div className={cn("no-scrollbar flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-photo", h)} aria-label="Fotos do imóvel">
      {allowed.map((p, i) => (
        <figure key={p.id} className="relative h-full w-[88%] shrink-0 snap-center overflow-hidden rounded-photo bg-line/40 sm:w-[70%]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <SafeImg src={p.url} alt={ROOM[p.room] || `Foto ${i + 1}`} loading="lazy" className="h-full w-full object-cover" />
          {(p.isIllustrative || p.isModelUnit || ROOM[p.room]) && (
            <figcaption className="absolute bottom-2 left-2 flex gap-1 text-[11px] font-medium">
              {ROOM[p.room] && <span className="rounded bg-black/55 px-1.5 py-0.5 text-white">{ROOM[p.room]}</span>}
              {p.isModelUnit && <span className="rounded bg-gorse px-1.5 py-0.5 text-black">Unidade-modelo</span>}
              {p.isIllustrative && <span className="rounded bg-gorse px-1.5 py-0.5 text-black">Ilustrativa</span>}
            </figcaption>
          )}
        </figure>
      ))}
    </div>
  );
}
