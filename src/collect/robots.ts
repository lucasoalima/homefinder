import { challengeVendor, looksLikeChallenge } from "./diagnose";

export interface RobotsRules {
  /** blocked = o servidor respondeu ao robots.txt com desafio anti-bot / 401 / 403 / 429 (não é "sem robots.txt"). */
  status: "found" | "absent" | "unreachable" | "blocked";
  httpStatus?: number;
  detail?: string;
  groups: { agents: string[]; rules: { allow: boolean; path: string }[]; crawlDelay?: number }[];
}

export function parseRobots(text: string): RobotsRules["groups"] {
  const groups: RobotsRules["groups"] = [];
  let current: RobotsRules["groups"][number] | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      if (value === "" && key === "disallow") continue; // "Disallow:" vazio = tudo liberado
      current.rules.push({ allow: key === "allow", path: value });
    } else if (key === "crawl-delay") {
      const n = Number(value);
      if (Number.isFinite(n)) current.crawlDelay = n;
    }
  }
  return groups;
}

function patternToRegex(path: string) {
  const anchored = path.endsWith("$");
  const body = (anchored ? path.slice(0, -1) : path).replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + body + (anchored ? "$" : ""));
}

/** RFC 9309: grupo do agente mais específico; regra mais longa vence; empate favorece Allow. */
export function isAllowed(rules: RobotsRules, url: string, agent = "homefinder"): { allowed: boolean; rule?: string; crawlDelay?: number } {
  if (rules.status !== "found") return { allowed: true };
  const a = agent.toLowerCase();
  const group =
    rules.groups.find((g) => g.agents.some((x) => x !== "*" && a.includes(x))) ??
    rules.groups.find((g) => g.agents.includes("*"));
  if (!group) return { allowed: true };
  const u = new URL(url);
  const target = u.pathname + u.search;
  let best: { allow: boolean; path: string } | null = null;
  for (const r of group.rules) {
    if (!patternToRegex(r.path).test(target)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return { allowed: best ? best.allow : true, rule: best ? `${best.allow ? "Allow" : "Disallow"}: ${best.path}` : undefined, crawlDelay: group.crawlDelay };
}

/** Texto para relatórios: "permite", "sem robots.txt", "não lido — desafio anti-bot (Cloudflare), HTTP 403"… */
export function describeRobots(rules: RobotsRules, url: string): string {
  if (rules.status === "found") { const v = isAllowed(rules, url); return v.allowed ? `permite${v.rule ? ` (${v.rule})` : ""}` : `NÃO permite (${v.rule})`; }
  if (rules.status === "absent") return `sem robots.txt (HTTP ${rules.httpStatus ?? "4xx"})`;
  if (rules.status === "blocked") return `não lido — ${rules.detail}${rules.httpStatus ? `, HTTP ${rules.httpStatus}` : ""}`;
  return `inacessível${rules.httpStatus ? ` (HTTP ${rules.httpStatus})` : " (erro de rede)"}`;
}

export async function fetchRobots(origin: string, fetchImpl: typeof fetch = fetch): Promise<RobotsRules> {
  try {
    const res = await fetchImpl(new URL("/robots.txt", origin), { signal: AbortSignal.timeout(10_000) });
    const text = await res.text().catch(() => "");
    const challenge = looksLikeChallenge(text);
    if (challenge || [401, 403, 429].includes(res.status)) {
      const vendor = challengeVendor(text);
      return { status: "blocked", groups: [], httpStatus: res.status, detail: challenge ? `desafio anti-bot${vendor ? ` (${vendor})` : ""}` : `HTTP ${res.status}` };
    }
    if (res.status >= 400 && res.status < 500) return { status: "absent", groups: [], httpStatus: res.status };
    if (!res.ok) return { status: "unreachable", groups: [], httpStatus: res.status };
    return { status: "found", groups: parseRobots(text), httpStatus: res.status };
  } catch {
    return { status: "unreachable", groups: [] };
  }
}
