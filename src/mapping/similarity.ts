const STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'the', 'of']);

/** "Cód. Produto" → "cod produto" (minúsculas, sem acento, sem pontuação). */
export function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function compactKey(value: string): string {
  return normalizeHeader(value).replace(/ /g, '');
}

function tokens(value: string): string[] {
  const all = normalizeHeader(value).split(' ').filter(Boolean);
  const meaningful = all.filter((t) => !STOPWORDS.has(t));
  return meaningful.length ? meaningful : all;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = curr;
  }
  return prev[b.length]!;
}

function levenshteinRatio(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 1 : 1 - levenshtein(a, b) / longest;
}

function tokenMatches(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  // Abreviações: "cod" ~ "codigo", "prod" ~ "produto", "desc" ~ "descricao".
  return short.length >= 3 && long.startsWith(short);
}

function tokenScore(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const used = new Set<number>();
  let matched = 0;
  for (const ta of a) {
    const index = b.findIndex((tb, i) => !used.has(i) && tokenMatches(ta, tb));
    if (index !== -1) {
      used.add(index);
      matched++;
    }
  }
  return (matched / a.length + matched / b.length) / 2;
}

/** Similaridade entre 0 e 1 de um cabeçalho com um apelido de coluna. */
export function similarity(header: string, alias: string): number {
  const a = compactKey(header);
  const b = compactKey(alias);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const byTokens = tokenScore(tokens(header), tokens(alias)) * 0.95;
  const byChars = levenshteinRatio(a, b) * 0.9;
  return Math.max(byTokens, byChars);
}
