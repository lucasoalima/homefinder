"use client";
import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";

/**
 * <img> que mostra um aviso honesto quando o servidor de fotos recusa a exibição fora do site de origem
 * (ex.: media.daft.ie respondeu HTTP 503 a fotos abertas a partir do app, em 14/11/2026), em vez de ícone quebrado.
 * A URL da foto continua guardada; o anúncio original segue acessível pelo link.
 */
export function SafeImg({ src, alt = "", className, loading, compact = false }: { src: string; alt?: string; className?: string; loading?: "eager" | "lazy"; compact?: boolean }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // A foto pode falhar antes do React ligar o onError (HTML vindo do servidor): confere ao montar.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, [src]);
  if (failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-line/40 p-2 text-center text-muted" title="O site de origem não permitiu exibir esta foto fora dele. Abra o anúncio original para ver.">
        <ImageOff className="h-5 w-5" aria-hidden />
        {!compact && <span className="text-xs">Foto não carregou: o site de origem recusou a exibição fora dele. Veja no anúncio original.</span>}
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={src} alt={alt} loading={loading} className={className} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}
