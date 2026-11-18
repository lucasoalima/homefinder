"use client";
import { useState } from "react";

/**
 * Lista dos outros imóveis da mesma imobiliária + "Refazer o texto" + "Já enviei".
 * Os marcados vão nos DOIS botões: refazem o texto citando todos, ou — se você já mandou pelo seu app de e-mail —
 * ficam registrados como "E-mail enviado" junto com este rascunho.
 */
export function GroupAndConfirm({ draftId, listingIds, groupable, regroup, confirm, canConfirm }: {
  draftId: number;
  listingIds: number[];
  groupable: { id: number; label: string }[];
  regroup: (f: FormData) => Promise<void>;
  confirm: (f: FormData) => Promise<void>;
  canConfirm: boolean;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <>
      {groupable.length > 0 && (
        <section className="mt-6 rounded-2xl bg-card p-4 ring-1 ring-line">
          <p className="font-medium">Outros imóveis desta imobiliária</p>
          <p className="text-sm text-muted">Marque os que entram neste mesmo e-mail. “Refazer o texto” gera a mensagem de novo citando todos (edições atuais são descartadas). Se você já mandou pelo seu app de e-mail, “Já enviei” registra os marcados também como <strong>E-mail enviado</strong>.</p>
          <div className="mt-2 space-y-1.5">
            {groupable.map((l) => (
              <label key={l.id} className="flex items-center gap-2 text-[15px]">
                <input type="checkbox" checked={picked.includes(l.id)} onChange={() => toggle(l.id)} className="h-4 w-4 accent-[rgb(var(--bay))]" />
                {l.label}
              </label>
            ))}
          </div>
          <form action={regroup} className="mt-3">
            <input type="hidden" name="replaces" value={draftId} />
            {listingIds.map((id) => <input key={id} type="hidden" name="listingIds" value={id} />)}
            {picked.map((id) => <input key={id} type="hidden" name="extraIds" value={id} />)}
            <button disabled={!picked.length} className="h-10 rounded-full border border-line px-4 text-sm font-medium disabled:opacity-40">Refazer o texto incluindo os marcados</button>
          </form>
        </section>
      )}
      {canConfirm && (
        <form action={confirm} className="mt-4 rounded-2xl bg-card p-4 ring-1 ring-line">
          <input type="hidden" name="id" value={draftId} />
          {picked.map((id) => <input key={id} type="hidden" name="extraIds" value={id} />)}
          <p className="font-medium">Enviou pelo seu app de e-mail?</p>
          <p className="mt-1 text-sm text-muted">O app não tem como saber. Confirme depois de enviar para registrar no histórico{picked.length ? ` — ${listingIds.length + picked.length} imóveis ficarão como “E-mail enviado”` : ""}.</p>
          <button className="mt-2 h-10 rounded-full border border-line px-4 text-sm font-medium">Já enviei{picked.length ? ` (${listingIds.length + picked.length} imóveis)` : ""}</button>
        </form>
      )}
    </>
  );
}
