import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDb } from "@/db/client";
import { gmailAccount, gmailConfig } from "@/email/gmail";
import { senderFromEnv } from "@/email/service";
import { disconnectGmailAction } from "../compose/actions";
import { saveWeightsAction, testNotifyAction } from "../intel/actions";
import { CRITERIA, CRITERION_LABEL } from "@/domain/ranking";
import { getWeights } from "@/lib/settings";
import { notifiersFromEnv } from "@/notify/channels";
import { lastScheduledRun, nextRunEstimate, scheduleFromEnv } from "@/schedule/scheduler";
import { anthropicFromEnv } from "@/ai/anthropic";

export const dynamic = "force-dynamic";

const ERR: Record<string, string> = {
  gmail_not_configured: "Faltam variáveis no .env: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REDIRECT_URI e TOKEN_ENCRYPTION_KEY.",
  invalid_state: "A autorização expirou ou veio de outra aba. Tente conectar de novo.",
  access_denied: "Você recusou o acesso no Google.",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const cfg = gmailConfig();
  const account = gmailAccount(getDb());
  const sender = senderFromEnv();
  const weights = getWeights(getDb());
  const channels = notifiersFromEnv().map((n) => n.name);
  const sched = scheduleFromEnv();
  const last = sched ? lastScheduledRun() : null;
  const ai = anthropicFromEnv();
  return (
    <div className="mx-auto max-w-2xl px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)]">
      <Link href="/" className="inline-flex h-10 items-center gap-1 text-[15px] font-medium text-bay"><ArrowLeft className="h-4 w-4" aria-hidden /> Imóveis</Link>
      <h1 className="mt-2 font-display text-[30px] font-bold tracking-tight">Configurações</h1>
      {sp.error && <p role="alert" className="mt-4 rounded-xl bg-rust/10 p-3 text-sm text-rust">{ERR[sp.error] ?? decodeURIComponent(sp.error)}</p>}
      {sp.connected && <p className="mt-4 rounded-xl bg-moss/10 p-3 text-sm text-moss">Gmail conectado.</p>}
      {sp.weights && <p className="mt-4 rounded-xl bg-moss/10 p-3 text-sm text-moss">Pesos salvos. O ranking foi recalculado.</p>}
      {sp.notified && <p className="mt-4 rounded-xl bg-moss/10 p-3 text-sm text-moss">Notificação de teste enviada.</p>}

      <section className="mt-6 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-medium">O que mais importa no ranking</h2>
        <p className="mt-1 text-sm text-muted">0 = ignorar, 10 = decisivo.</p>
        <form action={saveWeightsAction} className="mt-3 space-y-3">
          {CRITERIA.map((c) => (
            <label key={c} className="block text-sm">
              <span className="flex justify-between"><span>{CRITERION_LABEL[c]}</span><span className="text-muted">{weights[c]}</span></span>
              <input type="range" name={c} min={0} max={10} step={1} defaultValue={weights[c]} className="mt-1 w-full accent-[rgb(var(--bay))]" />
            </label>
          ))}
          <button className="h-10 rounded-full bg-ink px-4 text-sm font-medium text-bg">Salvar pesos</button>
        </form>
      </section>

      <section className="mt-4 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-medium">Busca automática</h2>
        <p className="mt-1 text-sm">{sched ? `Ligada: a cada ${sched.everyHours} h, entre ${sched.startHour}h e ${sched.endHour}h (${sched.timeZone}). ${last ? `Última: ${new Date(last).toLocaleString("pt-BR")}. Próxima por volta de ${nextRunEstimate(sched, last).toLocaleString("pt-BR")}.` : "Primeira execução em até 10 min."}` : "Desligada. Ative com SCHEDULER_ENABLED=1 no .env (o app precisa estar rodando)."}</p>
      </section>

      <section className="mt-4 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-medium">Notificações</h2>
        <p className="mt-1 text-sm">{channels.length ? `Canais ativos: ${channels.join(", ")}. Um resumo é enviado depois de cada busca que traga novidades.` : "Nenhum canal. Configure Telegram (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID) e/ou e-mail (NOTIFY_BY_EMAIL=1)."}</p>
        {channels.length > 0 && <form action={testNotifyAction}><button className="mt-3 h-10 rounded-full border border-line px-4 text-sm font-medium">Enviar teste</button></form>}
      </section>

      <section className="mt-4 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-medium">IA (fotos e respostas)</h2>
        <p className="mt-1 text-sm">{ai ? `Ligada (${ai.model ?? "claude-sonnet-5-5"}). Fotos analisadas ${process.env.AUTO_ANALYZE_PHOTOS === "1" ? "automaticamente após cada busca" : "sob demanda, no detalhe do imóvel"}.` : "Desligada. Configure ANTHROPIC_API_KEY para analisar fotos e extrair dados das respostas."}</p>
      </section>

      <section className="mt-6 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-medium">Gmail</h2>
        {!cfg ? (
          <p className="mt-1 text-sm text-muted">Não configurado. Siga “Configurar o Gmail” no README. Enquanto isso, os e-mails abrem no seu app de e-mail.</p>
        ) : account ? (
          <>
            <p className="mt-1 text-sm">Conectado como <span className="font-medium">{account.email ?? "conta Google"}</span> desde {new Date(account.connectedAt).toLocaleDateString("pt-BR")}.</p>
            <p className="mt-1 text-sm text-muted">Permissão concedida: somente enviar e-mails. O app não lê sua caixa de entrada.</p>
            <form action={disconnectGmailAction}><button className="mt-3 h-10 rounded-full border border-line px-4 text-sm font-medium">Desconectar</button></form>
          </>
        ) : (
          <a href="/api/auth/google/start" className="mt-3 inline-flex h-10 items-center rounded-full bg-bay px-4 text-sm font-medium text-white dark:text-bg">Conectar Gmail</a>
        )}
      </section>

      <section className="mt-4 rounded-2xl bg-card p-4 ring-1 ring-line">
        <h2 className="font-medium">Assinatura dos e-mails</h2>
        <p className="mt-1 text-sm">{sender.name}{sender.phone ? ` · ${sender.phone}` : ""}</p>
        <p className="mt-1 text-sm text-muted">Altere com SENDER_NAME e SENDER_PHONE no .env.</p>
      </section>
    </div>
  );
}
