/** "fetch failed" sozinho não diz nada: inclui o código da causa (ENOTFOUND, ECONNRESET, timeout…) e o servidor. */
export function describeFetchError(e: unknown, host: string): string {
  if (!(e instanceof Error)) return `${host}: ${String(e)}`;
  const cause = (e as Error & { cause?: { code?: string; message?: string } }).cause;
  const detail = cause?.code ?? cause?.message ?? (e.name === "TimeoutError" ? "tempo esgotado" : "");
  return `${host}: ${e.message}${detail ? ` (${detail})` : ""}`;
}
