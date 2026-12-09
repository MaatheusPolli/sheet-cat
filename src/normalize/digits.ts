import type { CellValue } from '../readers/types';
import { cellToString } from './text';
import { empty, invalid, isEmptyCell, value, type NormalizeResult } from './types';

/**
 * Códigos numéricos (EAN, NCM): remove máscara (pontos, traços, espaços) e
 * detecta o clássico EAN que o Excel converteu em notação científica.
 */
export function normalizeDigits(input: CellValue): NormalizeResult<string> {
  if (isEmptyCell(input)) return empty();
  if (typeof input === 'number') {
    if (!Number.isSafeInteger(input)) return invalid(`"${input}" perdeu dígitos ao ser salvo como número; formate a coluna como texto`);
    return value(String(input));
  }
  const raw = cellToString(input).trim();
  if (/^\d+([.,]\d+)?e\+?\d+$/i.test(raw)) {
    return invalid(`"${raw}" está em notação científica e perdeu dígitos; formate a coluna como texto`);
  }
  if (/^[\d\s.\-/]+$/.test(raw)) return value(raw.replace(/\D/g, ''));
  // Mantém o valor original para que a validação aponte o problema.
  return value(raw);
}
