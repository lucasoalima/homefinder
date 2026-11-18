import { getDb } from "@/db/client";
import { gmailAccount, gmailConfig, sendGmail } from "@/email/gmail";
import type { Notifier } from "./digest";

export class TelegramNotifier implements Notifier {
  readonly name = "telegram";
  constructor(private token: string, private chatId: string, private fetchImpl: typeof fetch = fetch) {}
  async send(_subject: string, text: string) {
    const res = await this.fetchImpl(`https://api.telegram.org/bot${this.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: this.chatId, text: text.slice(0, 4000), disable_web_page_preview: true }),
    });
    if (!res.ok) throw new Error(`Telegram HTTP ${res.status}`);
  }
}

/** Resumo por e-mail para você mesmo, usando o Gmail já conectado. */
export class GmailSelfNotifier implements Notifier {
  readonly name = "gmail";
  constructor(private to: string) {}
  async send(subject: string, text: string) {
    const cfg = gmailConfig();
    if (!cfg) throw new Error("Gmail não configurado");
    await sendGmail(getDb(), cfg, { to: this.to, subject, body: text });
  }
}

export function notifiersFromEnv(): Notifier[] {
  const out: Notifier[] = [];
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) out.push(new TelegramNotifier(process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_CHAT_ID));
  const to = process.env.NOTIFY_EMAIL || gmailAccount(getDb())?.email;
  if (process.env.NOTIFY_BY_EMAIL === "1" && to) out.push(new GmailSelfNotifier(to));
  return out;
}
