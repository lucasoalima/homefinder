import { Cat, CircleHelp, ShieldAlert, ShieldCheck, Ban, Mail as MailIcon, MailCheck, MailX, CircleCheck, CircleX, Clock3 } from "lucide-react";
import type { FinancialViability, PetPolicy } from "@/domain/types";
import { PET_LABELS } from "@/domain/types";
import { cn } from "@/lib/format";

const petTone: Record<PetPolicy, string> = {
  two_cats_allowed: "text-moss bg-moss/10",
  pet_friendly_unconfirmed: "text-bay bg-bay/10",
  not_stated: "text-muted bg-line/50",
  prohibited: "text-rust bg-rust/10",
};

export function PetBadge({ policy }: { policy: PetPolicy }) {
  const Icon = policy === "prohibited" ? Ban : policy === "not_stated" ? CircleHelp : Cat;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", petTone[policy])}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {PET_LABELS[policy]}
    </span>
  );
}

const finLabel: Record<FinancialViability, string> = {
  compatible: "Aceita sem emprego/fiador",
  to_confirm: "Requisitos a confirmar",
  incompatible: "Requisitos incompatíveis",
};
const finTone: Record<FinancialViability, string> = {
  compatible: "text-moss bg-moss/10",
  to_confirm: "text-gorse bg-gorse/10",
  incompatible: "text-rust bg-rust/10",
};

export function FinanceBadge({ viability }: { viability: FinancialViability }) {
  const Icon = viability === "compatible" ? ShieldCheck : ShieldAlert;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", finTone[viability])}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {finLabel[viability]}
    </span>
  );
}

export function SampleTag() {
  return (
    <span className="rounded-md border border-dashed border-gorse/70 px-1.5 py-0.5 text-[11px] font-medium text-gorse">
      Exemplo fictício
    </span>
  );
}

/**
 * Situação do contato com a imobiliária, bem visível:
 *  verde  = e-mail enviado (e etapas seguintes: aguardando, resposta, visita…)
 *  amarelo = e-mail pendente (não contatado / rascunho ainda não enviado)
 *  vermelho = descartado (por você ou candidatura inviável)
 */
export type ContactTone = "sent" | "pending" | "discarded";
const SENT = ["email_sent", "awaiting_reply", "reply_received", "more_info_needed", "application_possible", "viewing_scheduled"];
const CONTACT_TEXT: Record<string, string> = {
  not_contacted: "E-mail pendente", draft_ready: "Rascunho pronto — não enviado", email_sent: "E-mail enviado",
  awaiting_reply: "E-mail enviado · aguardando resposta", reply_received: "E-mail enviado · resposta recebida",
  more_info_needed: "E-mail enviado · pediram mais informações", application_possible: "E-mail enviado · candidatura possível",
  viewing_scheduled: "E-mail enviado · visita agendada", application_unviable: "Candidatura inviável", discarded: "Descartado",
};

export function contactTone(contactStatus: string, userStatus = "none"): ContactTone {
  if (userStatus === "discarded" || contactStatus === "discarded" || contactStatus === "application_unviable") return "discarded";
  return SENT.includes(contactStatus) ? "sent" : "pending";
}

export function ContactBadge({ contactStatus, userStatus = "none", size = "sm" }: { contactStatus: string; userStatus?: string; size?: "sm" | "lg" }) {
  const tone = contactTone(contactStatus, userStatus);
  const label = userStatus === "discarded" && contactStatus !== "discarded" ? "Descartado" : CONTACT_TEXT[contactStatus] ?? contactStatus;
  const Mail = tone === "sent" ? MailCheck : tone === "discarded" ? MailX : MailIcon;
  const Mark = tone === "sent" ? CircleCheck : tone === "discarded" ? CircleX : Clock3;
  const cls = {
    sent: "bg-moss/15 text-moss ring-moss/40",
    pending: "bg-gorse/15 text-gorse ring-gorse/40",
    discarded: "bg-rust/15 text-rust ring-rust/40",
  }[tone];
  const big = size === "lg";
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full font-semibold ring-1", big ? "px-3 py-1.5 text-sm" : "px-2.5 py-1 text-xs", cls)} title={`Contato: ${label}`}>
      <Mail className={big ? "h-5 w-5" : "h-4 w-4"} aria-hidden />
      {label}
      <Mark className={big ? "h-4 w-4" : "h-3.5 w-3.5"} aria-hidden />
    </span>
  );
}
