import Link from "next/link";
import { notFound } from "next/navigation";
import { inArray, eq } from "drizzle-orm";
import { ArrowLeft, Send, TriangleAlert, CircleCheck, Phone, ExternalLink } from "lucide-react";
import { getDb } from "@/db/client";
import { agencies, listings } from "@/db/schema";
import { buildEnquiry } from "@/domain/email";
import { HOUSEHOLD } from "@/domain/types";
import { gmailAccount, gmailConfig } from "@/email/gmail";
import { getDraft, groupableListings, lastSentToAgency, senderFromEnv } from "@/email/service";
import { ComposeForm } from "@/components/ComposeForm";
import { GroupAndConfirm } from "@/components/GroupAndConfirm";
import { eur } from "@/lib/format";
import { confirmMailtoAction, createDraftAction, saveDraftAction, sendDraftAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ComposePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  const db = getDb();
  const d = getDraft(db, id);
  if (!d) notFound();
  const items = db.select().from(listings).where(inArray(listings.id, d.listingIds)).all();
  const agency = d.agencyId ? db.select().from(agencies).where(eq(agencies.id, d.agencyId)).get() ?? null : null;
  const previous = lastSentToAgency(db, d.agencyId);
  const groupable = d.status === "draft" ? groupableListings(db, d.agencyId, d.listingIds) : [];
  const skipped = items.length ? buildEnquiry(items, agency, senderFromEnv(), HOUSEHOLD).skipped : [];
  const gmailReady = !!gmailConfig();
  const account = gmailAccount(db);
  const sent = d.status === "sent";
  const originalUrl = items.map((l) => l.canonicalUrl).find((u) => u && !u.includes("example.invalid"));

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)]">
      <Link href={`/listings/${d.listingIds[0]}`} className="inline-flex h-10 items-center gap-1 text-[15px] font-medium text-bay"><ArrowLeft className="h-4 w-4" aria-hidden /> Imóvel</Link>
      <h1 className="mt-2 font-display text-[28px] font-bold leading-tight tracking-tight">E-mail para {agency?.name ?? "a imobiliária"}</h1>
      <p className="mt-1 text-sm text-muted">{items.length} {items.length === 1 ? "imóvel" : "imóveis"} · rascunho #{d.id}</p>

      {sp.error && <p role="alert" className="mt-4 flex gap-2 rounded-xl bg-rust/10 p-3 text-sm text-rust"><TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />{decodeURIComponent(sp.error)}</p>}
      {sp.saved && <p className="mt-4 rounded-xl bg-moss/10 p-3 text-sm text-moss">Alterações salvas.</p>}
      {sent && (
        <p className="mt-4 flex gap-2 rounded-xl bg-moss/10 p-3 text-sm text-moss">
          <CircleCheck className="h-4 w-4 shrink-0" aria-hidden />
          Enviado {d.channel === "gmail" ? "pelo Gmail" : "pelo seu app de e-mail"} para {d.toAddress ?? "—"} em {new Date(d.sentAt!).toLocaleString("pt-BR")}. Registrado no histórico.
        </p>
      )}
      {!sent && previous && (
        <p className="mt-4 flex gap-2 rounded-xl bg-gorse/10 p-3 text-sm text-ink">
          <TriangleAlert className="h-4 w-4 shrink-0 text-gorse" aria-hidden />
          Você já escreveu para esta imobiliária em {new Date(previous.sentAt!).toLocaleDateString("pt-BR")} (“{previous.subject}”). Considere aguardar a resposta ou agrupar as perguntas.
        </p>
      )}

      {!sent && !d.toAddress && (
        <section className="mt-4 rounded-2xl bg-card p-4 text-sm ring-1 ring-line">
          <p className="font-medium">Sem e-mail verificado desta imobiliária</p>
          <p className="mt-1 text-muted">Copie o e-mail oficial do anúncio ou do site da imobiliária para o campo “Para”. O app não adivinha endereços.</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {agency?.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" aria-hidden />{agency.phone}</span>}
            {agency?.contactFormUrl && <a className="inline-flex items-center gap-1 text-bay" href={agency.contactFormUrl} target="_blank" rel="noopener noreferrer">Formulário de contato <ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>}
            {originalUrl && <a className="inline-flex items-center gap-1 text-bay" href={originalUrl} target="_blank" rel="noopener noreferrer">Anúncio original <ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>}
          </div>
        </section>
      )}

      <section className="mt-5">
        <ComposeForm id={d.id} to={d.toAddress ?? ""} subject={d.subject} body={d.body} readOnly={sent} save={saveDraftAction} />
      </section>

      {skipped.length > 0 && !sent && (
        <details className="mt-3 text-sm text-muted">
          <summary className="cursor-pointer">{skipped.length} pergunta(s) omitida(s) porque o anúncio já responde</summary>
          <ul className="mt-1 list-disc pl-5">{skipped.map((s) => <li key={s}>{s}</li>)}</ul>
        </details>
      )}

      {!sent && (
        <section className="mt-6 space-y-4">
          <div className="rounded-2xl bg-card p-4 ring-1 ring-line">
            <p className="font-medium">Enviar pelo Gmail</p>
            {!gmailReady ? (
              <p className="mt-1 text-sm text-muted">Gmail ainda não configurado neste computador (veja “Configurações”). Use o seu app de e-mail enquanto isso.</p>
            ) : !account ? (
              <p className="mt-1 text-sm text-muted"><a href="/api/auth/google/start" className="font-medium text-bay">Conectar Gmail</a> para enviar daqui.</p>
            ) : (
              <form action={sendDraftAction} className="mt-2 space-y-3">
                <input type="hidden" name="id" value={d.id} />
                <label className="flex items-start gap-2 text-[15px]">
                  <input type="checkbox" name="confirm" required className="mt-1 h-4 w-4 accent-[rgb(var(--bay))]" />
                  Revisei o texto e o destinatário. Nenhum documento será anexado.
                </label>
                <button disabled={!d.toAddress} className="inline-flex h-11 items-center gap-1.5 rounded-full bg-bay px-5 text-[15px] font-medium text-white disabled:opacity-40 dark:text-bg">
                  <Send className="h-4 w-4" aria-hidden /> Enviar de {account.email ?? "sua conta"}
                </button>
                {!d.toAddress && <p className="text-sm text-muted">Informe e salve o destinatário primeiro.</p>}
              </form>
            )}
          </div>
        </section>
      )}

      <GroupAndConfirm
        draftId={d.id}
        listingIds={d.listingIds}
        groupable={groupable.map((l) => ({ id: l.id, label: `${l.title.replace(/^\[[^\]]+\]\s*/, "")} · ${eur(l.priceMonthly)}` }))}
        regroup={createDraftAction}
        confirm={confirmMailtoAction}
        canConfirm={!sent}
      />
    </div>
  );
}
