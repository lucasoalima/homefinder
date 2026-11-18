import { displayUrl, isCached } from "@/photos/store";
import { cachePhotosAction } from "@/app/photos/actions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Mail } from "lucide-react";
import { getDb } from "@/db/client";
import { evaluateEligibility } from "@/domain/eligibility";
import { assessFinancialViability, parseFinancialRequirements } from "@/domain/financial";
import { FINANCIAL_LABELS, PROPERTY_LABELS, emptyFinancialRequirements, type FinancialRequirements } from "@/domain/types";
import { getListingDetail } from "@/lib/repo";
import { eur } from "@/lib/format";
import { ContactBadge, FinanceBadge, PetBadge, SampleTag } from "@/components/Badges";
import { Gallery } from "@/components/Gallery";
import { ListingsMap } from "@/components/ListingsMap";
import { getSchoolLocation } from "@/geo/enrich";
import { haversineMeters } from "@/geo/distance";
import { desc, eq as eqq } from "drizzle-orm";
import { replyMessages } from "@/db/schema";
import { scoreListing } from "@/domain/ranking";
import { getWeights } from "@/lib/settings";
import { latestAssessment, VISUAL_CRITERIA, VISUAL_LABEL } from "@/ai/vision";
import { anthropicFromEnv } from "@/ai/anthropic";
import type { ReplyExtraction } from "@/ai/replies";
import { PriceHistory, ScoreBreakdown } from "@/components/Intel";
import { analyzePhotosAction, applyReplyAction, saveReplyAction } from "@/app/intel/actions";
import { StatusButtons } from "@/components/StatusButtons";
import { contactUpdateAction, createDraftAction } from "@/app/compose/actions";
import { CONTACT_LABEL, CONTACT_STATUSES, type ContactStatus } from "@/email/service";

export const dynamic = "force-dynamic";

const yesNo = (v: boolean | null) => (v === null ? "Não informado" : v ? "Sim" : "Não");

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2.5 text-[15px] last:border-0">
      <dt className="text-muted">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}

const CHANGE_LABEL: Record<string, string> = {
  new: "Anúncio encontrado", price: "Preço alterado", availability: "Disponibilidade alterada",
  policy: "Política alterada", removed: "Removido ou expirado", other: "Alteração",
};

export default async function ListingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  if (!Number.isInteger(id) || id <= 0) notFound();
  const d = getListingDetail(getDb(), id);
  if (!d) notFound();
  const { listing: l } = d;
  const elig = evaluateEligibility(l);
  const fin = parseFinancialRequirements(l.financialRequirements);
  const viability = assessFinancialViability(fin);
  const req: FinancialRequirements = fin ?? emptyFinancialRequirements();
  const realUrl = l.canonicalUrl && !l.canonicalUrl.includes("example.invalid") ? l.canonicalUrl : null;
  const school = getSchoolLocation(getDb());
  const hasCoords = l.lat !== null && l.lng !== null;
  const allowed = d.photos.filter((p) => p.embedAllowed).map(({ id, url, room, isIllustrative, isModelUnit }) => ({ id, url: displayUrl(url), room, isIllustrative, isModelUnit }));
  const missingLocal = d.photos.filter((p) => p.embedAllowed && !isCached(p.url)).length;
  const db = getDb();
  const assessment = latestAssessment(db, l.id);
  const score = scoreListing(l, (assessment?.scores.overall as number | null) ?? null, getWeights(db));
  const aiReady = !!anthropicFromEnv();
  const replies = db.select().from(replyMessages).where(eqq(replyMessages.listingId, l.id)).orderBy(desc(replyMessages.id)).all();
  const priceChanges = d.changes.filter((c) => c.kind === "price").sort((a, b) => a.changedAt.localeCompare(b.changedAt));
  const pricePoints = l.priceMonthly === null && !priceChanges.length ? [] : [
    { at: l.firstSeenAt, price: Number(priceChanges[0]?.oldValue ?? l.priceMonthly) },
    ...priceChanges.map((c) => ({ at: c.changedAt, price: Number(c.newValue) })),
  ].filter((p) => Number.isFinite(p.price) && p.price > 0);
  const km = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)]">
      <Link href="/" className="inline-flex h-10 items-center gap-1 text-[15px] font-medium text-bay">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Voltar
      </Link>

      <div className="mt-2"><Gallery photos={allowed} hiddenCount={d.photos.length - allowed.length} originalUrl={realUrl} /></div>
      {missingLocal > 0 && realUrl && (
        <form action={cachePhotosAction} className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          <input type="hidden" name="listingId" value={l.id} />
          <button className="inline-flex h-9 items-center rounded-full border border-line bg-card px-3 font-medium text-ink">Baixar fotos ({missingLocal})</button>
          <span>O site de origem só mostra as fotos dentro dele; o app guarda uma cópia pelo Firecrawl (~{Math.ceil(missingLocal / 12)} crédito{missingLocal > 12 ? "s" : ""}).</span>
        </form>
      )}

      <div className="mt-5 flex flex-wrap gap-1.5">
        {l.isSample && <SampleTag />}
        {!l.isSample && <ContactBadge contactStatus={l.contactStatus} userStatus={l.userStatus} size="lg" />}
        <PetBadge policy={l.petPolicy} />
        <FinanceBadge viability={viability.viability} />
      </div>
      <h1 className="mt-3 font-display text-[26px] font-semibold leading-tight tracking-tight">{l.title.replace(/^\[Exemplo\]\s*/, "")}</h1>
      <p className="mt-1 text-muted">{[l.addressLine, l.eircode].filter(Boolean).join(" · ") || "Endereço não informado"}</p>
      <p className="mt-2 text-sm">
        <span className="font-medium">Encontrado em {d.source?.name ?? "fonte desconhecida"}</span>
        {realUrl ? (
          <> · <a href={realUrl} target="_blank" rel="noopener noreferrer" className="break-all text-bay underline underline-offset-2">{realUrl.replace(/^https?:\/\//, "")}</a></>
        ) : l.isSample ? <span className="text-muted"> · exemplo fictício, sem anúncio real</span> : null}
      </p>
      <p className="mt-4 font-display text-[36px] font-bold leading-none">
        {eur(l.priceMonthly)}{l.priceMonthly !== null && <span className="ml-1 text-base font-normal text-muted">/mês</span>}
      </p>
      {l.priceRaw && /week|semana|p\/?w/i.test(l.priceRaw) && (
        <p className="mt-1 text-sm text-muted">Convertido de “{l.priceRaw}” (×52÷12). Confirmar valor mensal com a imobiliária.</p>
      )}

      {(() => {
        const sentEv = d.contacts.find((c) => c.status === "email_sent");
        return l.contactStatus !== "not_contacted" && l.contactStatus !== "draft_ready" && sentEv ? (
          <p className="mt-3 rounded-xl bg-moss/10 p-3 text-sm text-moss">
            E-mail já enviado em {new Date(sentEv.createdAt).toLocaleDateString("pt-BR")}{sentEv.note ? ` — ${sentEv.note}` : ""}
          </p>
        ) : null;
      })()}
      <div className="mt-5 flex flex-wrap gap-2">
        <StatusButtons listing={l} />
        {realUrl && (
          <a href={realUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1 rounded-full border border-line px-3 text-sm font-medium">
            Abrir anúncio original <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        )}
        <form action={createDraftAction}>
          <input type="hidden" name="listingIds" value={l.id} />
          <button className="inline-flex h-10 items-center gap-1.5 rounded-full bg-bay px-4 text-sm font-medium text-white dark:text-bg">
            <Mail className="h-4 w-4" aria-hidden /> Preparar e-mail
          </button>
        </form>
      </div>
      {sp.error && <p role="alert" className="mt-3 rounded-xl bg-rust/10 p-3 text-sm text-rust">{decodeURIComponent(sp.error)}</p>}

      {(!elig.eligible || elig.warnings.length > 0) && (
        <section className="mt-6 rounded-2xl bg-card p-4 ring-1 ring-line">
          {!elig.eligible && <p className="font-medium text-rust">Excluído: {elig.reasons.join(", ")}</p>}
          {elig.warnings.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-sm text-muted">{elig.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          )}
        </section>
      )}

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold">Adequação para vocês</h2>
        <div className="mt-2"><ScoreBreakdown score={score} /></div>
        <p className="mt-1 text-xs text-muted">Pesos ajustáveis em <a href="/settings" className="text-bay">Ajustes</a>. Critério sem dado conta como neutro, nunca como reprovação.</p>
      </section>

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold">O imóvel</h2>
        <dl className="mt-2 rounded-2xl bg-card px-4 ring-1 ring-line">
          <Row k="Tipo" v={PROPERTY_LABELS[l.propertyType]} />
          <Row k="Empreendimento" v={l.developmentName ?? "—"} />
          <Row k="Unidade" v={l.unit ?? "Não informada"} />
          <Row k="Bairro" v={l.neighbourhood ?? "Não identificado"} />
          <Row k="Quartos / banheiros" v={`${l.bedrooms ?? "?"} / ${l.bathrooms ?? "?"}`} />
          <Row k="Área" v={l.areaSqm ? `${l.areaSqm} m²` : "Não informada"} />
          <Row k="Cozinha e banheiro privativos" v={l.sharedFacilities === null ? "Não confirmado" : l.sharedFacilities ? "Não (compartilhados)" : "Sim"} />
          <Row k="Mobiliado" v={yesNo(l.furnished)} />
          <Row k="Depósito" v={l.deposit ? eur(l.deposit) : "Não informado"} />
          <Row k="Disponível a partir de" v={l.availableFrom ?? "Não informado"} />
        </dl>
      </section>

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold">Localização e trajeto</h2>
        {hasCoords ? (
          <div className="mt-2">
            <ListingsMap
              points={[{ id: l.id, lat: l.lat!, lng: l.lng!, label: eur(l.priceMonthly).replace("Preço a confirmar", "Imóvel"), title: l.title, approximate: l.geoStatus === "approximate" }]}
              school={school ? { lat: school.lat, lng: school.lng } : null}
              height="260px"
              linkMarkers={false}
            />
          </div>
        ) : (
          <p className="mt-2 rounded-2xl bg-card p-4 text-sm text-muted ring-1 ring-line">Localização ainda não verificada. Ela é buscada automaticamente depois de cada coleta.</p>
        )}
        <dl className="mt-3 rounded-2xl bg-card px-4 ring-1 ring-line">
          <Row k="Até a English Path" v={
            l.commuteMinutes !== null ? `${l.commuteMinutes} min`
            : l.commuteCheckedAt ? "Rota não encontrada"
            : "Não verificado"} />
          {l.commuteSummary && l.commuteMinutes !== null && <Row k="Percurso" v={l.commuteSummary} />}
          {hasCoords && school && <Row k="Distância em linha reta" v={km(haversineMeters({ lat: l.lat!, lng: l.lng! }, school))} />}
          <Row k="Estação mais próxima" v={l.nearestRailName && l.nearestRailMeters !== null ? `${l.nearestRailName} · ${km(l.nearestRailMeters)} em linha reta` : l.busStopsWithin400m !== null ? "Nenhuma em 2 km" : "Não verificado"} />
          <Row k="Paradas de ônibus em 400 m" v={l.busStopsWithin400m ?? "Não verificado"} />
          <Row k="Precisão do endereço" v={l.geoStatus === "verified" ? (l.geoSource === "source" ? "Coordenadas do anúncio" : "Endereço confirmado") : l.geoStatus === "approximate" ? "Aproximada (rua ou bairro)" : "Não verificada"} />
        </dl>
        {l.commuteMinutes !== null && (
          <p className="mt-2 text-xs text-muted">Calculado por {l.commuteProvider} para segunda-feira às 8h15, incluindo caminhada e espera{l.commuteCheckedAt ? `, em ${new Date(l.commuteCheckedAt).toLocaleDateString("pt-BR")}` : ""}.</p>
        )}
      </section>

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold">Histórico de preço</h2>
        <div className="mt-2 rounded-2xl bg-card p-4 ring-1 ring-line"><PriceHistory points={pricePoints} /></div>
      </section>

      <section id="visual" className="mt-6 scroll-mt-4">
        <h2 className="font-display text-lg font-semibold">Avaliação visual</h2>
        {assessment ? (
          <div className="mt-2 rounded-2xl bg-card p-4 ring-1 ring-line">
            {assessment.looksPromotional && <p className="mb-2 rounded-lg bg-gorse/10 p-2 text-sm text-ink">As fotos parecem promocionais ou de unidade-modelo — podem não mostrar este apartamento.</p>}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {VISUAL_CRITERIA.map((c) => (
                <div key={c} className="flex justify-between gap-2"><dt className="text-muted">{VISUAL_LABEL[c]}</dt><dd className="font-medium">{assessment.scores[c] ?? "—"}</dd></div>
              ))}
            </dl>
            {assessment.notes && <p className="mt-3 text-sm">{assessment.notes}</p>}
            <p className="mt-2 text-xs text-muted">Análise subjetiva por IA ({assessment.model}) de {assessment.photoCount} fotos em {new Date(assessment.createdAt).toLocaleDateString("pt-BR")}. “—” = cômodo não aparece nas fotos. Não estima idade do prédio.</p>
          </div>
        ) : (
          <div className="mt-2 rounded-2xl bg-card p-4 text-sm ring-1 ring-line">
            {allowed.length === 0 ? <p className="text-muted">Sem fotos com exibição permitida para analisar.</p>
              : !aiReady ? <p className="text-muted">Análise por IA desligada (configure ANTHROPIC_API_KEY).</p>
              : (
                <form action={analyzePhotosAction}>
                  <input type="hidden" name="listingId" value={l.id} />
                  <p className="text-muted">Avalia modernidade, conservação, acabamentos, cozinha, banheiro, luz e mobília a partir das {allowed.length} fotos.</p>
                  <button className="mt-2 h-10 rounded-full border border-line px-4 text-sm font-medium">Analisar fotos</button>
                </form>
              )}
          </div>
        )}
      </section>

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold">Gatos</h2>
        <div className="mt-2 rounded-2xl bg-card p-4 ring-1 ring-line text-[15px]">
          <PetBadge policy={l.petPolicy} />
          <p className="mt-2 text-muted">{l.petEvidence ? `Trecho do anúncio: “${l.petEvidence}”` : "O anúncio não menciona animais. Perguntar à imobiliária."}</p>
        </div>
      </section>

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold">Requisitos financeiros</h2>
        <p className="mt-1 text-sm text-muted">{viability.reasons.join(" · ")}</p>
        <dl className="mt-2 rounded-2xl bg-card px-4 ring-1 ring-line">
          {(Object.keys(FINANCIAL_LABELS) as (keyof FinancialRequirements)[]).map((k) => {
            const r = req[k];
            const v = r.status === "unknown" ? <span className="text-gorse">Desconhecido</span>
              : typeof r.value === "boolean" ? (r.value ? "Sim" : "Não") : String(r.value);
            return <Row key={k} k={FINANCIAL_LABELS[k]} v={<span title={r.evidence ?? undefined}>{v}{r.status === "confirmed" && <span className="ml-1 text-xs text-moss">confirmado</span>}</span>} />;
          })}
        </dl>
      </section>

      {l.description && (
        <section className="mt-6">
          <h2 className="font-display text-lg font-semibold">Descrição do anúncio</h2>
          <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">{l.description}</p>
        </section>
      )}

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold">Histórico</h2>
        <ol className="mt-2 space-y-2 text-[15px]">
          {[...d.contacts.map((c) => ({ at: c.createdAt, text: `${CONTACT_LABEL[c.status as ContactStatus] ?? c.status}${c.note ? ` — ${c.note}` : ""}` })),
            ...d.changes.map((c) => ({ at: c.changedAt, text: `${CHANGE_LABEL[c.kind]}${c.oldValue ? `: ${c.oldValue} → ${c.newValue}` : ""}` }))]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((e, i) => (
              <li key={i} className="flex gap-3">
                <time className="w-24 shrink-0 text-muted">{new Date(e.at).toLocaleDateString("pt-BR")}</time>
                <span>{e.text}</span>
              </li>
            ))}
        </ol>
        {d.contacts.length === 0 && <p className="mt-2 text-sm text-muted">Nenhum contato com a imobiliária ainda.</p>}
        <form action={contactUpdateAction} className="mt-4 space-y-2 rounded-2xl bg-card p-4 ring-1 ring-line">
          <input type="hidden" name="listingId" value={l.id} />
          <label className="block text-sm font-medium" htmlFor="status">Atualizar situação do contato</label>
          <select id="status" name="status" defaultValue={l.contactStatus} className="h-11 w-full rounded-xl border border-line bg-card px-3 text-[15px]">
            {CONTACT_STATUSES.map((s) => <option key={s} value={s}>{CONTACT_LABEL[s]}</option>)}
          </select>
          <textarea name="note" rows={3} placeholder="Ex.: respondeu que aceita extratos, pede 2 meses de depósito" className="w-full rounded-xl border border-line bg-card px-3 py-2 text-[15px]" />
          <button className="h-10 rounded-full border border-line px-4 text-sm font-medium">Registrar</button>
        </form>
      </section>

      <section id="respostas" className="mt-6 scroll-mt-4">
        <h2 className="font-display text-lg font-semibold">Respostas da imobiliária</h2>
        {replies.map((r) => {
          const x = r.extracted as ReplyExtraction | null;
          const facts = x ? Object.entries(x).filter(([k, v]) => k !== "summary" && v && (v as { value: unknown }).value !== null) as [string, { value: unknown; quote: string }][] : [];
          return (
            <article key={r.id} className="mt-2 rounded-2xl bg-card p-4 ring-1 ring-line">
              <p className="text-xs text-muted">Recebida em {new Date(r.receivedAt).toLocaleString("pt-BR")} · #{r.id}</p>
              {x?.summary && <p className="mt-1 text-[15px]">{x.summary}</p>}
              {facts.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm">
                  {facts.map(([k, f]) => <li key={k}><span className="font-medium">{k}</span>: {String(f.value)} <span className="text-muted">— “{f.quote}”</span></li>)}
                </ul>
              )}
              {r.extractionError && <p className="mt-1 text-sm text-rust">Análise falhou: {r.extractionError}</p>}
              {x && facts.length > 0 && !r.appliedAt && (
                <form action={applyReplyAction} className="mt-2">
                  <input type="hidden" name="listingId" value={l.id} /><input type="hidden" name="replyId" value={r.id} />
                  <button className="h-9 rounded-full bg-bay px-3 text-sm font-medium text-white dark:text-bg">Aplicar ao imóvel</button>
                </form>
              )}
              {r.appliedAt && <p className="mt-1 text-xs text-moss">Aplicado em {new Date(r.appliedAt).toLocaleDateString("pt-BR")} — requisitos e pets atualizados com a citação como evidência.</p>}
              <details className="mt-2 text-sm"><summary className="cursor-pointer text-muted">Mensagem original</summary><p className="mt-1 whitespace-pre-line">{r.body}</p></details>
            </article>
          );
        })}
        <form action={saveReplyAction} className="mt-2 space-y-2 rounded-2xl bg-card p-4 ring-1 ring-line">
          <input type="hidden" name="listingId" value={l.id} />
          <label className="block text-sm font-medium" htmlFor="reply">Colar resposta recebida</label>
          <textarea id="reply" name="body" rows={5} placeholder="Cole aqui o e-mail da imobiliária" className="w-full rounded-xl border border-line bg-card px-3 py-2 text-[15px]" />
          <p className="text-xs text-muted">{aiReady ? "A IA extrai renda exigida, fiador, gatos etc. Só fatos com citação literal são aceitos; nada é aplicado sem você tocar em “Aplicar”." : "Configure ANTHROPIC_API_KEY para extrair os dados automaticamente. A mensagem fica salva como evidência de qualquer forma."}</p>
          <button className="h-10 rounded-full border border-line px-4 text-sm font-medium">Salvar resposta</button>
        </form>
      </section>

      <section className="mt-6 text-sm text-muted">
        <p>Fonte: {d.source?.name ?? "—"} · Anunciante: {d.agency?.name ?? "Não identificado"}</p>
        <p>Primeira coleta: {new Date(l.firstSeenAt).toLocaleString("pt-BR")} · Última verificação: {new Date(l.lastCheckedAt).toLocaleString("pt-BR")}</p>
      </section>
    </div>
  );
}
