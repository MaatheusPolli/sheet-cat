import { access } from 'node:fs/promises';
import { UsageError } from '../errors';
import { openCsv } from './csv.reader';
import { detectFormat } from './detect';
import type { ReadOptions, SheetSource } from './types';
import { openXlsx } from './xlsx.reader';

export async function openSheet(path: string, options: ReadOptions = {}): Promise<SheetSource> {
  const format = detectFormat(path);
  try {
    await access(path);
  } catch {
    throw new UsageError(`arquivo não encontrado: ${path}`);
  }
  return format === 'csv' ? openCsv(path, options) : openXlsx(path, options);
}

export type * from './types';
