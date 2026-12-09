import type { CellValue } from '../readers/types';
import { parseDecimal, roundTo } from './price';
import { cellToString } from './text';
import { empty, invalid, isEmptyCell, value, type NormalizeResult } from './types';

export type WeightUnit = 'g' | 'kg' | 'mg' | 'lb' | 'oz';
export type LengthUnit = 'mm' | 'cm' | 'm' | 'in';

const WEIGHT_TO_KG: Record<WeightUnit, number> = { mg: 1e-6, g: 0.001, kg: 1, lb: 0.45359237, oz: 0.028349523125 };
const LENGTH_TO_CM: Record<LengthUnit, number> = { mm: 0.1, cm: 1, m: 100, in: 2.54 };

const WEIGHT_ALIASES: Record<string, WeightUnit> = {
  mg: 'mg',
  g: 'g',
  gr: 'g',
  grs: 'g',
  grama: 'g',
  gramas: 'g',
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  quilo: 'kg',
  quilos: 'kg',
  lb: 'lb',
  lbs: 'lb',
  oz: 'oz',
};

const LENGTH_ALIASES: Record<string, LengthUnit> = {
  mm: 'mm',
  cm: 'cm',
  m: 'm',
  mt: 'm',
  mts: 'm',
  metro: 'm',
  metros: 'm',
  in: 'in',
  pol: 'in',
  '"': 'in',
};

function splitMeasure(raw: string): { amount: string; unit: string } | undefined {
  const match = raw.trim().match(/^(-?[\d.,]+)\s*([a-zA-Z"]*)\.?$/);
  if (!match) return undefined;
  return { amount: match[1]!, unit: match[2]!.toLowerCase() };
}

function normalizeMeasure<U extends string>(
  input: CellValue,
  defaultUnit: U,
  aliases: Record<string, U>,
  factors: Record<U, number>,
  kind: string,
  example: string,
): NormalizeResult<number> {
  if (isEmptyCell(input)) return empty();
  const raw = cellToString(input).trim();
  const parts = typeof input === 'number' ? { amount: raw, unit: '' } : splitMeasure(raw);
  const amount = typeof input === 'number' ? input : parts && parseDecimal(parts.amount);
  if (!parts || amount === undefined) return invalid(`"${raw}" não é ${kind} válido (ex.: ${example})`);
  const unit = parts.unit === '' ? defaultUnit : aliases[parts.unit];
  if (!unit) return invalid(`unidade "${parts.unit}" desconhecida em "${raw}"`);
  if (amount < 0) return invalid(`"${raw}" não pode ser negativo`);
  const normalized = roundTo(amount * factors[unit], 4);
  return Number.isFinite(normalized) ? value(normalized) : invalid(`"${raw}" não é ${kind} válido (ex.: ${example})`);
}

/** Peso em kg. Sem unidade explícita usa `defaultUnit`. */
export function normalizeWeight(input: CellValue, defaultUnit: WeightUnit = 'kg'): NormalizeResult<number> {
  return normalizeMeasure(input, defaultUnit, WEIGHT_ALIASES, WEIGHT_TO_KG, 'um peso', '1,5 kg ou 1500g');
}

/** Dimensão em cm. Sem unidade explícita usa `defaultUnit`. */
export function normalizeLength(input: CellValue, defaultUnit: LengthUnit = 'cm'): NormalizeResult<number> {
  return normalizeMeasure(input, defaultUnit, LENGTH_ALIASES, LENGTH_TO_CM, 'uma medida', '12,5 cm ou 125mm');
}
