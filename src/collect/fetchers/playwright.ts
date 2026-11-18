import { challengeNeedsHuman, challengeType, challengeVendor, classifyResponse, looksLikeChallenge } from "../diagnose";
import type { Fetcher, FetchRequest, FetchResult } from "../types";

type BrowserContext = import("playwright").BrowserContext;
type Browser = import("playwright").Browser;

export interface PlaywrightOptions {
  headless?: boolean;
  settleMs?: number;
  timeoutMs?: number;
  /**
   * Navegador instalado a usar no lugar do Chromium do Playwright: "chrome" (Google Chrome) ou "msedge".
   * Vazio = Chromium baixado por `npx playwright install chromium`.
   */
  channel?: string;
  /** Pasta de perfil persistente (cookies/sessão guardados entre execuções, como um navegador normal). */
  profileDir?: string;
  /**
   * Quanto esperar (ms) quando o site serve uma verificação automática de navegador (ex.: "Just a moment…"):
   * o próprio navegador executa a verificação e o site recarrega a página. Desafios que exigem interação
   * humana (CAPTCHA/Turnstile) NÃO são resolvidos — a falha é registrada como desafio anti-bot.
   */
  challengeWaitMs?: number;
}

/**
 * Navegador real rodando na SUA máquina (sua conexão, seu IP). Para sites que montam o conteúdo
 * via JavaScript ou recusam clientes HTTP simples. Um contexto por execução, páginas em série.
 */
export class PlaywrightFetcher implements Fetcher {
  readonly method = "playwright" as const;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private loadError: string | null = null;

  constructor(private opts: PlaywrightOptions = {}) {}

  available() {
    return this.loadError ? { ok: false as const, reason: this.loadError } : { ok: true as const };
  }

  private async ensure() {
    if (this.context) return this.context;
    try {
      const { chromium } = await import("playwright");
      const base = {
        headless: this.opts.headless ?? true,
        ...(this.opts.channel ? { channel: this.opts.channel } : {}),
      };
      const ctxOpts = { locale: "en-IE", timezoneId: "Europe/Dublin", viewport: { width: 1280, height: 900 } };
      if (this.opts.profileDir) {
        this.context = await chromium.launchPersistentContext(this.opts.profileDir, { ...base, ...ctxOpts });
      } else {
        this.browser = await chromium.launch(base);
        this.context = await this.browser.newContext(ctxOpts);
      }
      return this.context;
    } catch (e) {
      const hint = this.opts.channel ? `verifique se o navegador "${this.opts.channel}" está instalado` : `rode "npx playwright install chromium"`;
      this.loadError = `Chromium indisponível: ${hint} (${e instanceof Error ? e.message.split("\n")[0] : e})`;
      throw new Error(this.loadError);
    }
  }

  async fetch(req: FetchRequest): Promise<FetchResult> {
    let page: import("playwright").Page | null = null;
    try {
      const ctx = await this.ensure();
      page = await ctx.newPage();
      // Status da ÚLTIMA navegação do documento principal (a verificação automática recarrega a página).
      let status = 200;
      const p = page;
      p.on("response", (r) => {
        if (r.request().isNavigationRequest() && r.frame() === p.mainFrame()) status = r.status();
      });
      const res = await page.goto(req.url, { waitUntil: "domcontentloaded", timeout: this.opts.timeoutMs ?? 45_000 });
      status = res?.status() ?? status;
      await page.waitForLoadState("networkidle", { timeout: this.opts.settleMs ?? 8_000 }).catch(() => undefined);
      let html = await page.content();

      // Verificação automática do navegador: aguarda o próprio site liberar e recarregar a página.
      const waitMs = this.opts.challengeWaitMs ?? 20_000;
      if (looksLikeChallenge(html) && waitMs > 0) {
        const deadline = Date.now() + waitMs;
        while (Date.now() < deadline && looksLikeChallenge(html)) {
          await page.waitForTimeout(1_000);
          html = await page.content().catch(() => html);
        }
        if (!looksLikeChallenge(html)) {
          await page.waitForLoadState("networkidle", { timeout: this.opts.settleMs ?? 8_000 }).catch(() => undefined);
          html = await page.content();
        }
      }

      const finalUrl = page.url();
      // Se o conteúdo real chegou depois da verificação, o 403 inicial não vale mais.
      const effectiveStatus = !looksLikeChallenge(html) && status === 403 && html.length > 30_000 ? 200 : status;
      const kind = classifyResponse(effectiveStatus, html, finalUrl);
      if (kind) {
        const vendor = kind === "antibot_challenge" ? challengeVendor(html) : null;
        const human = kind === "antibot_challenge" && challengeNeedsHuman(html);
        const mode = `${this.opts.headless === false ? "visível" : "headless"}${this.opts.channel ? `, ${this.opts.channel}` : ""}`;
        const ctype = challengeType(html);
        const extra = kind === "antibot_challenge"
          ? ` — desafio${vendor ? ` ${vendor}` : ""}${ctype ? ` (cType ${ctype}${human ? ", widget de verificação humana na página" : ""})` : human ? " (widget de verificação humana na página)" : ""} não liberado em ${Math.round(waitMs / 1000)} s — não contornado`
          : "";
        return { ok: false, method: this.method, url: req.url, kind, status, message: `HTTP ${status} no navegador (${mode})${extra}`, body: html.slice(0, 500_000) };
      }
      return { ok: true, method: this.method, url: req.url, finalUrl, status: effectiveStatus, html, creditsUsed: 0 };
    } catch (e) {
      const msg = e instanceof Error ? e.message.split("\n")[0] : String(e);
      return { ok: false, method: this.method, url: req.url, kind: /timeout/i.test(msg) ? "timeout" : "network", message: msg };
    } finally {
      await page?.close().catch(() => undefined);
    }
  }

  async close() {
    await this.context?.close().catch(() => undefined);
    await this.browser?.close().catch(() => undefined);
    this.context = null;
    this.browser = null;
  }
}
