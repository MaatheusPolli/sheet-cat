import chardet from 'chardet';
import iconv from 'iconv-lite';
import { extname } from 'node:path';
import { UsageError } from '../errors';
import type { SheetFormat } from './types';

const CSV_EXTENSIONS = new Set(['.csv', '.tsv', '.txt']);
const XLSX_EXTENSIONS = new Set(['.xlsx', '.xlsm']);

export function detectFormat(path: string): SheetFormat {
  const ext = extname(path).toLowerCase();
  if (CSV_EXTENSIONS.has(ext)) return 'csv';
  if (XLSX_EXTENSIONS.has(ext)) return 'xlsx';
  if (ext === '.xls') {
    throw new UsageError(`o formato .xls (Excel 97-2003) não é suportado; salve "${path}" como .xlsx ou .csv`);
  }
  throw new UsageError(`extensão "${ext || '(nenhuma)'}" não reconhecida; use .csv, .tsv, .txt ou .xlsx`);
}

const LATIN_FAMILY = /^(iso-8859-\d+|windows-125\d)$/i;

function isValidUtf8(buffer: Uint8Array): boolean {
  // Ignora até 3 bytes finais: a amostra pode cortar um caractere multibyte ao meio.
  for (let cut = 0; cut <= Math.min(3, buffer.length); cut++) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, buffer.length - cut));
      return true;
    } catch {
      // tenta com um corte maior
    }
  }
  return false;
}

/**
 * Detecta o encoding de uma amostra do arquivo. Planilhas brasileiras antigas
 * costumam vir em Windows-1252/ISO-8859-1, então qualquer palpite "latino"
 * incerto cai em windows-1252 (superconjunto do ISO-8859-1).
 */
export function detectEncoding(sample: Uint8Array): string {
  if (sample[0] === 0xff && sample[1] === 0xfe) return 'utf-16le';
  if (sample[0] === 0xfe && sample[1] === 0xff) return 'utf-16be';
  if (isValidUtf8(sample)) return 'utf-8';
  const guess = chardet.detect(sample);
  if (!guess || LATIN_FAMILY.test(guess)) return 'windows-1252';
  const normalized = guess.toLowerCase();
  if (normalized.startsWith('utf-16')) return normalized;
  return iconv.encodingExists(normalized) ? normalized : 'windows-1252';
}

export function isUtf8(encoding: string): boolean {
  return /^utf-?8$/i.test(encoding);
}

export function assertEncoding(encoding: string): string {
  if (!iconv.encodingExists(encoding)) {
    throw new UsageError(`encoding "${encoding}" não suportado`);
  }
  return encoding.toLowerCase();
}

const DELIMITER_CANDIDATES = [',', ';', '\t', '|'] as const;

/**
 * Escolhe o delimitador mais consistente nas primeiras linhas: precisa aparecer
 * no cabeçalho e, de preferência, com a mesma contagem em todas as linhas.
 */
export function detectDelimiter(text: string): string {
  const records: string[] = [];
  let unquoted = '';
  let quoted = false;
  let hasQuotedField = false;
  for (let i = 0; i < text.length && records.length < 20; i++) {
    const char = text[i]!;
    if (char === '"') {
      quoted = !quoted;
      hasQuotedField = true;
    } else if (!quoted && (char === '\n' || char === '\r')) {
      if (hasQuotedField || unquoted.trim()) records.push(unquoted);
      unquoted = '';
      hasQuotedField = false;
    } else if (!quoted) {
      unquoted += char;
    }
  }
  if (!quoted && records.length < 20 && (hasQuotedField || unquoted.trim())) records.push(unquoted);
  let best: string = ',';
  let bestScore = 0;
  for (const candidate of DELIMITER_CANDIDATES) {
    const counts = records.map((line) => line.split(candidate).length - 1);
    const headerCount = counts[0] ?? 0;
    if (headerCount === 0) continue;
    const consistent = counts.filter((c) => c === headerCount).length / counts.length;
    const score = consistent * 1000 + headerCount;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

export function describeDelimiter(delimiter: string): string {
  switch (delimiter) {
    case '\t':
      return 'tab';
    case ',':
      return 'vírgula (,)';
    case ';':
      return 'ponto e vírgula (;)';
    case '|':
      return 'pipe (|)';
    default:
      return JSON.stringify(delimiter);
  }
}

/** Garante nomes de coluna únicos e não vazios. */
export function uniqueHeaders(raw: string[]): string[] {
  const bases = raw.map((value, index) => value.trim().replace(/\s+/g, ' ') || `Coluna ${index + 1}`);
  const reserved = new Set(bases);
  const seen = new Map<string, number>();
  return bases.map((base) => {
    let n = (seen.get(base) ?? 0) + 1;
    while (n > 1 && reserved.has(`${base} (${n})`)) n++;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}
