/**
 * Cliente mínimo da Messages API (https://docs.claude.com/en/api/messages).
 * Modelo configurável: ANTHROPIC_MODEL (padrão claude-sonnet-5-5). Chave só no servidor.
 */
export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "url"; url: string } | { type: "base64"; media_type: string; data: string } };

export interface AnthropicOpts { apiKey: string; model?: string; fetchImpl?: typeof fetch; baseUrl?: string }

export function anthropicFromEnv(): AnthropicOpts | null {
  return process.env.ANTHROPIC_API_KEY ? { apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_MODEL || undefined } : null;
}

export async function complete(opts: AnthropicOpts, system: string, content: ContentBlock[], maxTokens = 1500): Promise<{ text: string; model: string }> {
  const model = opts.model ?? "claude-sonnet-5-5";
  const res = await (opts.fetchImpl ?? fetch)(`${opts.baseUrl ?? "https://api.anthropic.com"}/v1/messages`, {
    method: "POST",
    signal: AbortSignal.timeout(120_000),
    headers: { "content-type": "application/json", "x-api-key": opts.apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content }] }),
  });
  const body = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`Anthropic API: ${body.error?.message ?? `HTTP ${res.status}`}`);
  return { text: (body.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n"), model };
}

/** Extrai o primeiro objeto JSON da resposta (tolera ```json ... ```). */
export function parseJsonObject(text: string): unknown {
  const clean = text.replace(/```(?:json)?/g, "");
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Resposta sem JSON");
  return JSON.parse(clean.slice(start, end + 1));
}
