import type { CellValue } from '../readers/types';
import { cellToString } from './text';
import { empty, invalid, isEmptyCell, value, type NormalizeResult } from './types';

/**
 * Converte um texto numérico no formato brasileiro ou internacional em número.
 *
 * Regras de separador:
 *  - com "." e "," o último que aparece é o decimal (1.234,56 | 1,234.56);
 *  - só ",": uma ocorrência é decimal (10,5); várias são milhar (1,234,567);
 *  - só ".": várias são milhar (1.234.567); uma seguida de exatamente 3 dígitos
 *    é milhar (1.500 → 1500, convenção brasileira); caso contrário decimal (10.5).
 */
export function parseDecimal(raw: string): number | undefined {
  let text = raw.trim().replace(/\s+/g, '');
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  }
  if (!/^\d[\d.,]*$/.test(text) && !/^[.,]\d+$/.test(text)) return undefined;

  const lastDot = text.lastIndexOf('.');
  const lastComma = text.lastIndexOf(',');
  let normalized: string;
  if (lastDot !== -1 && lastComma !== -1) {
    const decimal = lastDot > lastComma ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    const [intPart, fracPart, ...rest] = text.split(decimal);
    if (rest.length || fracPart?.includes(thousands)) return undefined;
    if (!/^\d{1,3}([.,]\d{3})*$/.test(intPart ?? '')) return undefined;
    normalized = `${intPart!.split(thousands).join('')}.${fracPart}`;
  } else if (lastComma !== -1 || lastDot !== -1) {
    const sep = lastComma !== -1 ? ',' : '.';
    const parts = text.split(sep);
    if (parts.length > 2) {
      if (!parts.slice(1).every((p) => p.length === 3)) return undefined;
      normalized = parts.join('');
    } else if (sep === '.' && parts[1]!.length === 3 && parts[0] !== '' && parts[0] !== '0') {
      normalized = parts.join('');
    } else {
      normalized = `${parts[0] || '0'}.${parts[1]}`;
    }
  } else {
    normalized = text;
  }
  const result = Number(normalized);
  if (!Number.isFinite(result)) return undefined;
  return negative ? -result : result;
}

export function roundTo(n: number, decimals: number): number {
  const factor = 10 ** decimals;
  const scaled = (n + Number.EPSILON) * factor;
  return Number.isFinite(scaled) ? Math.round(scaled) / factor : n;
}

const CURRENCY = /^(r\$|us\$|\$|brl|usd|€)/i;

/** Preço: aceita "R$ 1.234,56", "1234.56", "10,5". Retorna com 2 casas. */
export function normalizePrice(input: CellValue): NormalizeResult<number> {
  if (isEmptyCell(input)) return empty();
  if (typeof input === 'number') return Number.isFinite(input) ? value(roundTo(input, 2)) : invalid('não é um número');
  const raw = cellToString(input).trim();
  const withoutCurrency = raw.replace(/\s+/g, '').replace(CURRENCY, '').replace(/^-(r\$|\$)/i, '-');
  const parsed = parseDecimal(withoutCurrency);
  if (parsed === undefined) return invalid(`"${raw}" não é um preço válido (ex.: 1.234,56)`);
  return value(roundTo(parsed, 2));
}

/** Inteiro (estoque): aceita "10", "1.000", "10,0". */
export function normalizeInteger(input: CellValue): NormalizeResult<number> {
  if (isEmptyCell(input)) return empty();
  const raw = cellToString(input).trim();
  const parsed = typeof input === 'number' ? input : parseDecimal(raw);
  if (parsed === undefined || !Number.isFinite(parsed)) return invalid(`"${raw}" não é um número inteiro`);
  if (!Number.isInteger(parsed)) return invalid(`"${raw}" não é um número inteiro`);
  return value(parsed);
}
