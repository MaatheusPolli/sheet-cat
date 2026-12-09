import type { CellValue } from '../readers/types';
import { cellToString } from './text';
import { empty, invalid, isEmptyCell, value, type NormalizeResult } from './types';

const TRUE = new Set(['sim', 's', '1', 'true', 'verdadeiro', 'v', 'yes', 'y', 'x', 'ativo', 'ativado', 'on', 'ok']);
const FALSE = new Set(['nao', 'n', '0', 'false', 'falso', 'f', 'no', 'inativo', 'desativado', 'off', '-']);

export function normalizeBoolean(input: CellValue): NormalizeResult<boolean> {
  if (isEmptyCell(input)) return empty();
  if (typeof input === 'boolean') return value(input);
  if (typeof input === 'number') {
    if (input === 1) return value(true);
    if (input === 0) return value(false);
  }
  const raw = cellToString(input).trim();
  const key = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  if (TRUE.has(key)) return value(true);
  if (FALSE.has(key)) return value(false);
  return invalid(`"${raw}" não é um valor booleano (use sim/não, 1/0, true/false)`);
}
