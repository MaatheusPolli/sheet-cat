import type { CellValue } from '../readers/types';
import { empty, isEmptyCell, value, type NormalizeResult } from './types';

// Caracteres de controle (exceto quebra de linha/tab) e espaços invisíveis.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‍﻿]/g;

export function cellToString(input: CellValue): string {
  if (input === null) return '';
  if (input instanceof Date) return input.toISOString();
  return String(input);
}

/** trim, remove caracteres invisíveis, colapsa espaços e normaliza para NFC. */
export function cleanText(raw: string): string {
  return raw.normalize('NFC').replace(CONTROL, '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\r?\n */g, '\n').trim();
}

export function normalizeText(input: CellValue): NormalizeResult<string> {
  if (isEmptyCell(input)) return empty();
  const text = cleanText(cellToString(input));
  return text === '' ? empty() : value(text);
}

/** Lista separada por |, ; ou quebra de linha (ex.: URLs de imagens). */
export function normalizeList(input: CellValue): NormalizeResult<string[]> {
  if (isEmptyCell(input)) return empty();
  const items = cellToString(input)
    .split(/[|;\n]+/)
    .map(cleanText)
    .filter(Boolean);
  return items.length ? value(items) : empty();
}
