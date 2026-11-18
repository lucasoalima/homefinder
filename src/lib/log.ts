type Level = "debug" | "info" | "warn" | "error";
/** Log estruturado (JSON por linha). Nunca registrar tokens ou dados pessoais. */
export function log(level: Level, msg: string, ctx: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...ctx });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
}
