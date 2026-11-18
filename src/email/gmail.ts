import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import { appState } from "@/db/schema";
import { decrypt, encrypt } from "./crypto";

/** gmail.send permite SOMENTE enviar — o app não lê sua caixa nesta etapa. openid/email mostram qual conta está conectada. */
export const GMAIL_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.send"];
const TOKEN_KEY = "gmail_oauth";

export interface GmailConfig { clientId: string; clientSecret: string; redirectUri: string; encryptionKey: string }

export function gmailConfig(): GmailConfig | null {
  const { GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret, GOOGLE_OAUTH_REDIRECT_URI: redirectUri, TOKEN_ENCRYPTION_KEY: encryptionKey } = process.env;
  return clientId && clientSecret && redirectUri && encryptionKey ? { clientId, clientSecret, redirectUri, encryptionKey } : null;
}

export function authUrl(cfg: GmailConfig, state: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", GMAIL_SCOPES.join(" "));
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  u.searchParams.set("state", state);
  return u.toString();
}

interface Stored { refreshToken: string; email: string | null; connectedAt: string }

export function gmailAccount(db: DB): { email: string | null; connectedAt: string } | null {
  const row = db.select().from(appState).where(eq(appState.key, TOKEN_KEY)).get();
  if (!row) return null;
  const { email, connectedAt } = JSON.parse(row.value) as { email: string | null; connectedAt: string };
  return { email, connectedAt };
}

function emailFromIdToken(idToken?: string): string | null {
  try { return idToken ? (JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString()).email ?? null) : null; } catch { return null; }
}

export async function exchangeCode(db: DB, cfg: GmailConfig, code: string, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: "authorization_code" }),
  });
  const body = (await res.json()) as { refresh_token?: string; id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.refresh_token) throw new Error(`Google OAuth: ${body.error_description ?? body.error ?? "sem refresh_token"}`);
  const stored: Stored = { refreshToken: encrypt(body.refresh_token, cfg.encryptionKey), email: emailFromIdToken(body.id_token), connectedAt: new Date().toISOString() };
  db.insert(appState).values({ key: TOKEN_KEY, value: JSON.stringify(stored) }).onConflictDoUpdate({ target: appState.key, set: { value: JSON.stringify(stored) } }).run();
  return stored.email;
}

export function disconnectGmail(db: DB) {
  db.delete(appState).where(eq(appState.key, TOKEN_KEY)).run();
}

async function accessToken(db: DB, cfg: GmailConfig, fetchImpl: typeof fetch) {
  const row = db.select().from(appState).where(eq(appState.key, TOKEN_KEY)).get();
  if (!row) throw new Error("Gmail não conectado");
  const stored = JSON.parse(row.value) as Stored;
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: decrypt(stored.refreshToken, cfg.encryptionKey), grant_type: "refresh_token" }),
  });
  const body = (await res.json()) as { access_token?: string; error?: string };
  if (!res.ok || !body.access_token) {
    // invalid_grant = token revogado ou expirado (apps em modo "Testing" expiram em ~7 dias)
    throw new Error(body.error === "invalid_grant" ? "Autorização do Gmail expirou — conecte de novo" : `Falha ao renovar token: ${body.error ?? res.status}`);
  }
  return { token: body.access_token, from: stored.email };
}

const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

/** Mensagem RFC 2822 em texto puro UTF-8, sem anexos (o app nunca anexa documentos). */
export function buildMime(o: { from: string | null; to: string; subject: string; body: string }) {
  const lines = [
    ...(o.from ? [`From: ${o.from}`] : []),
    `To: ${o.to}`,
    `Subject: ${encodeHeader(o.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(o.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n"),
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

export async function sendGmail(db: DB, cfg: GmailConfig, msg: { to: string; subject: string; body: string }, fetchImpl: typeof fetch = fetch) {
  const { token, from } = await accessToken(db, cfg, fetchImpl);
  const res = await fetchImpl("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: buildMime({ from, ...msg }) }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok || !body.id) throw new Error(`Gmail: ${body.error?.message ?? `HTTP ${res.status}`}`);
  return body.id;
}
