import { FIELD_SPECS, PRODUCT_FIELDS, type ProductField } from '../domain/product';
import { similarity } from './similarity';

export interface MappingCandidate {
  field: ProductField;
  score: number;
}

export interface AutoMapSuggestion {
  header: string;
  field?: ProductField;
  score: number;
  /** Precisa de confirmação humana: score baixo ou outro campo quase empatado. */
  ambiguous: boolean;
  alternatives: MappingCandidate[];
}

export interface AutoMapResult {
  mapping: Partial<Record<ProductField, string>>;
  suggestions: AutoMapSuggestion[];
}

export interface AutoMapOptions {
  /** Score mínimo para sugerir um campo. */
  minScore?: number;
  /** Score a partir do qual a sugestão é considerada segura. */
  confidentScore?: number;
  /** Diferença mínima para o segundo colocado para não ser ambíguo. */
  margin?: number;
}

export type Vocabulary = Partial<Record<ProductField, string[]>>;

function fieldScore(header: string, field: ProductField, vocabulary: Vocabulary): number {
  const aliases = [field, FIELD_SPECS[field].label, ...(vocabulary[field] ?? [])];
  return Math.max(...aliases.map((alias) => similarity(header, alias)));
}

/**
 * Sugere um mapeamento coluna → campo por similaridade (RF03). Cada coluna e
 * cada campo são usados no máximo uma vez (atribuição gulosa pelo maior score).
 */
export function autoMap(headers: string[], vocabulary: Vocabulary, options: AutoMapOptions = {}): AutoMapResult {
  const { minScore = 0.6, confidentScore = 0.85, margin = 0.1 } = options;
  const scores = new Map<string, MappingCandidate[]>();
  const pairs: Array<{ header: string } & MappingCandidate> = [];
  for (const header of headers) {
    const candidates = PRODUCT_FIELDS.map((field) => ({ field, score: fieldScore(header, field, vocabulary) }))
      .filter((c) => c.score >= minScore)
      .sort((a, b) => b.score - a.score);
    scores.set(header, candidates);
    for (const c of candidates) pairs.push({ header, ...c });
  }
  pairs.sort((a, b) => b.score - a.score);

  const assigned = new Map<string, MappingCandidate>();
  const usedFields = new Set<ProductField>();
  for (const pair of pairs) {
    if (assigned.has(pair.header) || usedFields.has(pair.field)) continue;
    assigned.set(pair.header, { field: pair.field, score: pair.score });
    usedFields.add(pair.field);
  }

  const mapping: Partial<Record<ProductField, string>> = {};
  const suggestions = headers.map((header): AutoMapSuggestion => {
    const choice = assigned.get(header);
    const alternatives = (scores.get(header) ?? []).filter((c) => c.field !== choice?.field).slice(0, 3);
    if (!choice) return { header, score: 0, ambiguous: false, alternatives };
    mapping[choice.field] = header;
    const runnerUp = alternatives[0]?.score ?? 0;
    const ambiguous = choice.score < confidentScore || choice.score - runnerUp < margin;
    return { header, field: choice.field, score: choice.score, ambiguous, alternatives };
  });
  return { mapping, suggestions };
}
