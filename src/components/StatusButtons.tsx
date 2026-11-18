import { Star, X, Undo2 } from "lucide-react";
import { updateUserStatus } from "@/app/actions";
import type { Listing } from "@/db/schema";
import { cn } from "@/lib/format";

const btn = "inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium transition-colors hover:bg-line/40";

export function StatusButtons({ listing, compact = false }: { listing: Pick<Listing, "id" | "userStatus">; compact?: boolean }) {
  const fav = listing.userStatus === "favorite";
  const discarded = listing.userStatus === "discarded";
  return (
    <div className="flex gap-2">
      <form action={updateUserStatus}>
        <input type="hidden" name="id" value={listing.id} />
        <input type="hidden" name="status" value={fav ? "none" : "favorite"} />
        <button type="submit" className={cn(btn, compact && "w-10 px-0", fav && "border-gorse bg-gorse/10 text-gorse")} aria-pressed={fav} aria-label={fav ? "Remover dos favoritos" : "Favoritar"} title={fav ? "Remover dos favoritos" : "Favoritar"}>
          <Star className={cn("h-4 w-4", fav && "fill-current")} aria-hidden />
          {!compact && (fav ? "Favorito" : "Favoritar")}
        </button>
      </form>
      <form action={updateUserStatus}>
        <input type="hidden" name="id" value={listing.id} />
        <input type="hidden" name="status" value={discarded ? "none" : "discarded"} />
        <button type="submit" className={cn(btn, compact && "w-10 px-0")} aria-label={discarded ? "Restaurar" : "Descartar"} title={discarded ? "Restaurar" : "Descartar"}>
          {discarded ? <Undo2 className="h-4 w-4" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
          {!compact && (discarded ? "Restaurar" : "Descartar")}
        </button>
      </form>
    </div>
  );
}
