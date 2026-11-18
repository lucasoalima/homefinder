import type { PetPolicy } from "./types";

export interface PetClassification {
  policy: PetPolicy;
  /** Trecho do texto que justificou a classificação (null quando não informado). */
  evidence: string | null;
}

// Ordem importa: proibições explícitas vencem; depois permissões específicas para 2 gatos;
// depois permissões genéricas. Sem menção => "not_stated" (NUNCA tratado como proibido).
const PROHIBITED = [
  /\b(strictly\s+)?no\s+pets?\b/i,
  /\bpets?\s+(are\s+)?not\s+(allowed|permitted|accepted)\b/i,
  /\bno\s+(cats?|animals)\b/i,
  /\b(cats?|animals)\s+(are\s+)?not\s+(allowed|permitted|accepted)\b/i,
  /\bpet[-\s]?free\b/i,
];
const TWO_CATS = [
  /\b(two|2)\s+cats?\s+(are\s+)?(allowed|permitted|welcome|accepted|ok|fine)\b/i,
  /\b(up\s+to|max(imum)?\s+(of\s+)?)\s*(two|2)\s+(cats|pets)\b/i,
];
const PET_FRIENDLY = [
  /\bpet[-\s]?friendly\b/i,
  /\bpets?\s+(are\s+)?(allowed|permitted|welcome|considered|negotiable|accepted|ok)\b/i,
  /\bcats?\s+(are\s+)?(allowed|permitted|welcome|considered|accepted|ok)\b/i,
  /\bpets?\s+on\s+request\b/i,
];

function snippet(text: string, m: RegExpMatchArray): string {
  const start = Math.max(0, (m.index ?? 0) - 30);
  const end = Math.min(text.length, (m.index ?? 0) + m[0].length + 30);
  return (start > 0 ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}

function firstMatch(text: string, patterns: RegExp[]) {
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m;
  }
  return null;
}

/**
 * Classificação heurística a partir do texto do anúncio. É um primeiro filtro:
 * a evidência é guardada para revisão humana e pode ser sobrescrita pela resposta da imobiliária.
 */
export function classifyPetPolicy(text: string | null | undefined): PetClassification {
  if (!text?.trim()) return { policy: "not_stated", evidence: null };
  const prohibited = firstMatch(text, PROHIBITED);
  // "no pets except cats" / "no dogs, cats ok" -> não é proibição para gatos
  if (prohibited && !/\bno\s+pets?\s+(except|other\s+than)\s+cats?\b/i.test(text)) {
    return { policy: "prohibited", evidence: snippet(text, prohibited) };
  }
  const two = firstMatch(text, TWO_CATS);
  if (two) return { policy: "two_cats_allowed", evidence: snippet(text, two) };
  const friendly = firstMatch(text, PET_FRIENDLY) ?? text.match(/\bno\s+pets?\s+(except|other\s+than)\s+cats?\b/i);
  if (friendly) return { policy: "pet_friendly_unconfirmed", evidence: snippet(text, friendly) };
  return { policy: "not_stated", evidence: null };
}
