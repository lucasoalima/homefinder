import type { FailureKind } from "./types";

const CHALLENGE_TITLE = /<title>[^<]*(just a moment|attention required|security check|access denied|are you a robot|pardon our interruption|verify you are human)[^<]*<\/title>/i;
const CHALLENGE_MARKERS = /(cf-chl-|challenge-platform|_cf_chl_opt|px-captcha|perimeterx|datadome|captcha-delivery|incapsula|distil_r_captcha)/i;

/**
 * Classifica uma resposta HTTP. Páginas grandes com "captcha" em scripts (ex.: reCAPTCHA de
 * formulário de contato) NÃO são tratadas como bloqueio — só desafios que substituem o conteúdo.
 */
/** A página é um desafio anti-bot que substitui o conteúdo? */
export function looksLikeChallenge(html: string) {
  return CHALLENGE_TITLE.test(html) || (html.length < 30000 && CHALLENGE_MARKERS.test(html));
}

/** Identifica o fornecedor do desafio pelo HTML devolvido (só para o diagnóstico). */
export function challengeVendor(html: string): string | null {
  if (/cf-chl-|challenge-platform|_cf_chl_opt|cdn-cgi\/challenge|cf-turnstile|Cloudflare/i.test(html)) return "Cloudflare";
  if (/px-captcha|perimeterx|_pxAppId/i.test(html)) return "PerimeterX/HUMAN";
  if (/datadome|captcha-delivery/i.test(html)) return "DataDome";
  if (/incapsula|_Incapsula_Resource|imperva/i.test(html)) return "Imperva/Incapsula";
  if (/akamai|_abck|bm-verify/i.test(html)) return "Akamai";
  return null;
}

/** O desafio exige interação humana (CAPTCHA/Turnstile visível)? Isso NÃO é contornado. */
export function challengeNeedsHuman(html: string) {
  return /cf-turnstile|g-recaptcha|h-captcha|px-captcha|captcha-delivery|Verify you are human/i.test(html);
}

/** Tipo do desafio Cloudflare declarado na própria página (cType: managed / interactive / non-interactive / jschl). */
export function challengeType(html: string): string | null {
  return html.match(/cType:\s*'([a-z_-]+)'/i)?.[1] ?? null;
}

export function classifyResponse(status: number, html: string, finalUrl: string): FailureKind | null {
  if (status === 401) return "auth_required";
  // Redirecionado para uma página de login => conteúdo exige autenticação.
  if (/\/(log-?in|sign-?in|auth\/signin)\/?$/i.test(new URL(finalUrl).pathname)) return "auth_required";
  if (status === 429) return "rate_limited";
  if (status === 404 || status === 410) return "not_found";
  if (looksLikeChallenge(html)) return "antibot_challenge";
  if (status === 403 || status === 503) return html.length < 30000 ? "antibot_challenge" : "http_error";
  if (status >= 400) return "http_error";
  return null;
}

export const FAILURE_LABEL: Record<FailureKind, string> = {
  network: "Erro de rede",
  timeout: "Tempo esgotado",
  http_error: "Erro HTTP",
  not_found: "Página não encontrada (URL de busca errada?)",
  antibot_challenge: "Desafio anti-bot servido a este método",
  rate_limited: "Limite de requisições atingido",
  auth_required: "Conteúdo exige login",
  robots_disallowed: "Bloqueado pelo robots.txt",
  missing_credentials: "Credencial não configurada",
  budget_exceeded: "Orçamento de créditos atingido",
  not_configured: "Fonte sem URL de busca configurada",
};
