import Link from "next/link";
import { ExternalLink, Mail, MapPin, BedDouble, Clock, TrainFront, Ruler, Bus } from "lucide-react";
import { haversineMeters } from "@/geo/distance";
import type { FilteredListing } from "@/domain/filters";
import { PROPERTY_LABELS } from "@/domain/types";
import { eur, relativeDays } from "@/lib/format";
import { ContactBadge, FinanceBadge, PetBadge, SampleTag } from "./Badges";
import { PhotoStrip } from "./PhotoStrip";
import { ScoreBadge } from "./Intel";
import { StatusButtons } from "./StatusButtons";
import { createDraftAction } from "@/app/compose/actions";
import { CONTACT_LABEL as CL, type ContactStatus } from "@/email/service";

export function ListingCard({ item, photos, agencyContacted = false, sourceName, school }: { item: FilteredListing; photos: Parameters<typeof PhotoStrip>[0]["photos"]; agencyContacted?: boolean; sourceName?: string | null; school?: { lat: number; lng: number } | null }) {
  const { listing: l, eligibility, finance } = item;
  const straight = school && l.lat !== null && l.lng !== null ? haversineMeters({ lat: l.lat, lng: l.lng }, school) : null;
  const isOriginalReal = l.canonicalUrl && !l.canonicalUrl.includes("example.invalid");
  return (
    <article className="overflow-hidden rounded-[20px] bg-card p-3 ring-1 ring-line">
      <PhotoStrip photos={photos} originalUrl={l.canonicalUrl} />
      <div className="px-1 pt-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-display text-[28px] font-semibold leading-none tracking-tight">
            {eur(l.priceMonthly)}
            {l.priceMonthly !== null && <span className="ml-1 text-sm font-normal text-muted">/mês</span>}
          </p>
          <span className="text-right text-xs text-muted">
            {!l.isSample && sourceName && <span className="mr-1.5 rounded-full bg-bay/10 px-2 py-0.5 font-medium text-bay">via {sourceName}</span>}
            {relativeDays(l.firstSeenAt)}
          </span>
        </div>
        <h2 className="mt-2 text-[15px] font-medium leading-snug">
          <Link href={`/listings/${l.id}`} className="hover:underline">{l.title.replace(/^\[Exemplo\]\s*/, "")}</Link>
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden />{l.neighbourhood ?? "Bairro não identificado"}</span>
          <span className="inline-flex items-center gap-1"><BedDouble className="h-3.5 w-3.5" aria-hidden />{PROPERTY_LABELS[l.propertyType]}{l.bedrooms ? ` · ${l.bedrooms} qto` : ""}</span>
          <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden />{l.commuteMinutes !== null ? `${l.commuteMinutes} min até a escola` : "Trajeto não verificado"}</span>
          {straight !== null && (
            <span className="inline-flex items-center gap-1" title="Distância em linha reta até a English Path (não é tempo de viagem)"><Ruler className="h-3.5 w-3.5" aria-hidden />{straight < 1000 ? `${straight} m` : `${(straight / 1000).toFixed(1)} km`} da escola (linha reta)</span>
          )}
          {l.busStopsWithin400m !== null && l.busStopsWithin400m > 0 && (
            <span className="inline-flex items-center gap-1"><Bus className="h-3.5 w-3.5" aria-hidden />{l.busStopsWithin400m} parada{l.busStopsWithin400m > 1 ? "s" : ""} de ônibus em 400 m</span>
          )}
          {l.nearestRailName && l.nearestRailMeters !== null && (
            <span className="inline-flex items-center gap-1"><TrainFront className="h-3.5 w-3.5" aria-hidden />{l.nearestRailName} a {l.nearestRailMeters < 1000 ? `${l.nearestRailMeters} m` : `${(l.nearestRailMeters / 1000).toFixed(1)} km`}</span>
          )}
        </p>
        {!l.isSample && <div className="mt-3"><ContactBadge contactStatus={l.contactStatus} userStatus={l.userStatus} /></div>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.score && <ScoreBadge score={item.score} />}
          {l.isSample && <SampleTag />}
          <PetBadge policy={l.petPolicy} />
          <FinanceBadge viability={finance.viability} />
        </div>
        {!eligibility.eligible && (
          <p className="mt-2 text-sm font-medium text-rust">Excluído: {eligibility.reasons.join(", ")}</p>
        )}
        {eligibility.eligible && eligibility.warnings.length > 0 && (
          <p className="mt-2 text-xs text-muted">A confirmar: {eligibility.warnings.join(" · ").toLowerCase()}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Link href={`/listings/${l.id}`} className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-medium text-bg">Ver detalhes</Link>
          <StatusButtons listing={l} compact />
          {isOriginalReal && (
            <a href={l.canonicalUrl!} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1 rounded-full border border-line px-3 text-sm font-medium">
              Original <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </a>
          )}
          <form action={createDraftAction}>
            <input type="hidden" name="listingIds" value={l.id} />
            <button className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium">
              <Mail className="h-4 w-4" aria-hidden /> E-mail
            </button>
          </form>
        </div>
        <p className="mt-2 text-xs text-muted">
          Contato: {CL[l.contactStatus as ContactStatus]}
          {l.contactStatus === "not_contacted" && agencyContacted && " · imobiliária já contatada por outro imóvel"}
        </p>
      </div>
    </article>
  );
}
