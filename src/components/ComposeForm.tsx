"use client";
import { useMemo, useState } from "react";
import { Mail } from "lucide-react";
import { mailtoUrl } from "@/domain/email";

/** Editor do rascunho: salvar grava no banco; o link mailto acompanha o texto em tempo real. */
export function ComposeForm({ id, to, subject, body, readOnly, save }: { id: number; to: string; subject: string; body: string; readOnly: boolean; save: (fd: FormData) => Promise<void> }) {
  const [t, setT] = useState(to);
  const [s, setS] = useState(subject);
  const [b, setB] = useState(body);
  const dirty = t !== to || s !== subject || b !== body;
  const href = useMemo(() => mailtoUrl(t.trim() || null, s, b), [t, s, b]);
  const field = "w-full rounded-xl border border-line bg-card px-3 text-[15px] disabled:opacity-80";
  return (
    <form action={save} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <label className="block text-sm font-medium">Para
        <input name="to" type="email" value={t} onChange={(e) => setT(e.target.value)} disabled={readOnly} placeholder="E-mail oficial da imobiliária" className={`${field} mt-1 h-11`} />
      </label>
      <label className="block text-sm font-medium">Assunto
        <input name="subject" value={s} onChange={(e) => setS(e.target.value)} disabled={readOnly} className={`${field} mt-1 h-11`} />
      </label>
      <label className="block text-sm font-medium">Mensagem
        <textarea name="body" value={b} onChange={(e) => setB(e.target.value)} disabled={readOnly} rows={22} className={`${field} mt-1 py-2 font-[inherit] leading-relaxed`} />
      </label>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={!dirty} className="h-11 rounded-full bg-ink px-5 text-[15px] font-medium text-bg disabled:opacity-40">Salvar alterações</button>
          <a href={href} className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line px-4 text-[15px] font-medium">
            <Mail className="h-4 w-4" aria-hidden /> Abrir no meu app de e-mail
          </a>
          {dirty && <span className="text-sm text-gorse">Alterações não salvas — salve antes de enviar pelo Gmail.</span>}
          {href.length > 1900 && <span className="text-sm text-muted">Mensagem longa: alguns apps de e-mail podem cortar o texto pelo link.</span>}
        </div>
      )}
    </form>
  );
}
