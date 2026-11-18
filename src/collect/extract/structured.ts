/** Extratores determinísticos (sem LLM, sem custo) a partir do HTML bruto. */

export function extractNextData(html: string): unknown | null {
  const m = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

/** Percorre um JSON e devolve os objetos que satisfazem o predicado, sem descer dentro deles. */
export function collectObjects(root: unknown, match: (o: Record<string, unknown>) => boolean, limit = 2000): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const stack: unknown[] = [root];
  const seen = new Set<unknown>();
  while (stack.length && out.length < limit) {
    const node = stack.pop();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);
    if (Array.isArray(node)) { for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]); continue; }
    const o = node as Record<string, unknown>;
    if (match(o)) { out.push(o); continue; }
    for (const v of Object.values(o)) if (v && typeof v === "object") stack.push(v);
  }
  return out;
}

export function extractJsonLd(html: string): unknown[] {
  const out: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const v = JSON.parse(m[1].trim());
      if (Array.isArray(v)) out.push(...v);
      else if (v && typeof v === "object" && Array.isArray((v as { "@graph"?: unknown[] })["@graph"])) out.push(...(v as { "@graph": unknown[] })["@graph"]);
      else out.push(v);
    } catch { /* JSON-LD inválido é comum; ignorar */ }
  }
  return out;
}

export function metaContent(html: string, prop: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop.replace(/[:.]/g, "\\$&")}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop.replace(/[:.]/g, "\\$&")}["']`, "i");
  const m = html.match(re);
  return m ? decodeEntities(m[1] ?? m[2]) : null;
}

export function extractLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    try { out.add(new URL(decodeEntities(m[1]), baseUrl).toString()); } catch { /* ignore */ }
  }
  return [...out];
}

export function decodeEntities(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
}

export function stripTags(html: string) {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
export const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") { const m = v.match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; }
  return null;
};
