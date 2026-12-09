import type { CellValue } from '../readers/types';

export type NormalizeResult<T> = { ok: true; value: T | undefined } | { ok: false; message: string };

export type Normalizer<T> = (input: CellValue) => NormalizeResult<T>;

export const empty = <T>(): NormalizeResult<T> => ({ ok: true, value: undefined });
export const value = <T>(v: T): NormalizeResult<T> => ({ ok: true, value: v });
export const invalid = <T>(message: string): NormalizeResult<T> => ({ ok: false, message });

export function isEmptyCell(input: CellValue): boolean {
  return input === null || (typeof input === 'string' && input.trim() === '');
}
