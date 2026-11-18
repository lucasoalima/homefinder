export const eur = (n: number | null | undefined) =>
  n === null || n === undefined ? "Preço a confirmar" : `€${n.toLocaleString("pt-BR")}`;

export function relativeDays(iso: string, now = Date.now()) {
  const d = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (d <= 0) return "hoje";
  if (d === 1) return "ontem";
  return `há ${d} dias`;
}

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
