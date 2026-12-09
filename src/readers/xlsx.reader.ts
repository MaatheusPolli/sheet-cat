import ExcelJS from 'exceljs';
import { createRequire } from 'node:module';
import { StringDecoder } from 'node:string_decoder';
import { UsageError } from '../errors';
import { uniqueHeaders } from './detect';
import type { CellValue, RawRow, ReadOptions, SheetSource } from './types';

type ExcelRow = { number: number; values: unknown };

/** Converte os vários formatos de célula do exceljs em um valor simples. */
export function toCellValue(value: unknown): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) {
      return (v.richText as Array<{ text?: string }>).map((t) => t.text ?? '').join('');
    }
    if ('result' in v) return toCellValue(v.result);
    if ('formula' in v || 'sharedFormula' in v || 'error' in v) return null;
    if ('text' in v) return toCellValue(v.text);
  }
  return String(value);
}

function rowCells(row: ExcelRow): CellValue[] {
  const values = Array.isArray(row.values) ? (row.values as unknown[]) : [];
  // row.values é 1-based (índice 0 vazio) e esparso.
  const cells: CellValue[] = [];
  for (let i = 1; i < values.length; i++) cells.push(toCellValue(values[i]));
  return cells;
}

function isBlank(cells: CellValue[]): boolean {
  return cells.every((c) => c === null || (typeof c === 'string' && c.trim() === ''));
}

function matchesSheet(wanted: string | undefined, name: string, position: number): boolean {
  if (wanted === undefined) return position === 1;
  if (/^\d+$/.test(wanted)) return Number(wanted) === position;
  return wanted.trim().toLowerCase() === name.trim().toLowerCase();
}

/** Decodifica UTF-8 respeitando caracteres multibyte divididos entre chunks. */
async function* decodeUtf8(chunks: AsyncIterable<Buffer | string>): AsyncGenerator<string> {
  const decoder = new StringDecoder('utf8');
  for await (const chunk of chunks) {
    const text = typeof chunk === 'string' ? chunk : decoder.write(chunk);
    if (text) yield text;
  }
  const rest = decoder.end();
  if (rest) yield rest;
}

type Internals = Record<'_parseWorksheet' | '_parseSharedStrings' | '_parseWorkbook' | '_parseRels', (...args: unknown[]) => unknown>;

/**
 * O leitor streaming do exceljs decodifica cada chunk de bytes isoladamente,
 * corrompendo acentos que caem na fronteira entre chunks ("não" → "n��o").
 * Aqui os streams são decodificados antes de chegar ao parser XML. Também
 * evita o crash ao pular abas lidas de arquivos temporários (veja abaixo).
 */
function fixUtf8Decoding(reader: object): void {
  const internals = reader as Internals;
  const worksheet = internals._parseWorksheet;
  internals._parseWorksheet = function (this: unknown, iterator: unknown, ...rest: unknown[]) {
    // Quando a aba vem de um arquivo temporário e é pulada (--sheet), o exceljs
    // apaga o temporário antes de o stream abrir: sem listener, o ENOENT vira
    // exceção não tratada. Erros da aba lida continuam chegando pelo iterador.
    (iterator as { on?: (event: string, fn: () => void) => void }).on?.('error', () => undefined);
    return worksheet.call(this, decodeUtf8(iterator as AsyncIterable<Buffer>), ...rest);
  };
  for (const method of ['_parseSharedStrings', '_parseWorkbook', '_parseRels'] as const) {
    const original = internals[method];
    internals[method] = function (this: unknown, entry: unknown, ...rest: unknown[]) {
      (entry as { setEncoding?: (e: string) => void }).setEncoding?.('utf8');
      return original.call(this, entry, ...rest);
    };
  }
}

let unzipperPatched = false;

/**
 * O parser do unzipper 0.10 (usado pelo exceljs) emite 'end' assim que termina
 * de *receber* o arquivo, com entradas do zip ainda no buffer de leitura. O
 * exceljs para de iterar nesse 'end' falso e perde as últimas entradas — em
 * arquivos com xl/workbook.xml no fim, a leitura falha de forma intermitente
 * ("Cannot read properties of undefined (reading 'sheets')"); com o
 * sharedStrings.xml no fim, os textos sairiam errados. Aqui só o 'end' real,
 * emitido depois que o buffer esvazia, é repassado.
 */
function fixUnzipperPrematureEnd(): void {
  if (unzipperPatched) return;
  unzipperPatched = true;
  const require = createRequire(import.meta.url);
  const fromExceljs = createRequire(require.resolve('exceljs'));
  const Parse = (fromExceljs('unzipper') as { Parse?: { prototype: Record<string, unknown> } }).Parse;
  if (!Parse?.prototype) return;
  const emit = Parse.prototype.emit as (this: unknown, event: string, ...args: unknown[]) => boolean;
  Parse.prototype.emit = function (this: { _readableState?: { endEmitted?: boolean } }, event: string, ...args: unknown[]) {
    if (event === 'end' && this._readableState && !this._readableState.endEmitted) return false;
    return emit.call(this, event, ...args);
  };
}

export async function openXlsx(path: string, options: ReadOptions = {}): Promise<SheetSource> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, {
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'ignore',
    worksheets: 'emit',
    entries: 'ignore',
  });
  fixUtf8Decoding(reader);
  fixUnzipperPrematureEnd();
  const workbook = reader as unknown as { model?: { sheets?: Array<{ name: string }> }; stream?: { destroy(): void } };
  let sheetNames: string[] = [];
  let selectedName: string | undefined;

  async function* walk(): AsyncGenerator<ExcelRow> {
    let position = 0;
    for await (const worksheet of reader) {
      position++;
      const name = (worksheet as unknown as { name: string }).name;
      const names = workbook.model?.sheets?.map((sheet) => sheet.name);
      if (names?.length) sheetNames = names;
      else sheetNames.push(name);
      const index = names?.indexOf(name) ?? -1;
      if (!matchesSheet(options.sheet, name, index < 0 ? position : index + 1)) continue;
      selectedName = name;
      for await (const row of worksheet) yield row as unknown as ExcelRow;
      return;
    }
  }

  const iterator = walk();
  let headerRow: ExcelRow | undefined;
  try {
    for (;;) {
      const next = await iterator.next();
      if (next.done) break;
      if (!isBlank(rowCells(next.value))) {
        headerRow = next.value;
        break;
      }
    }
  } catch (error) {
    throw new UsageError(`não foi possível ler "${path}" como XLSX: ${(error as Error).message}`);
  }

  if (selectedName === undefined) {
    const available = sheetNames.length ? sheetNames.map((s) => `"${s}"`).join(', ') : '(nenhuma)';
    throw new UsageError(`aba "${options.sheet ?? 1}" não encontrada; abas disponíveis: ${available}`);
  }

  const headers = uniqueHeaders(
    (headerRow ? rowCells(headerRow) : []).map((c) => (c === null ? '' : c instanceof Date ? c.toISOString() : String(c))),
  );
  let consumed = false;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await iterator.return(undefined);
    (reader as unknown as { stream?: { destroy(): void } }).stream?.destroy();
  };

  return {
    headers,
    meta: { format: 'xlsx', sheet: selectedName, sheets: sheetNames, headerLine: headerRow?.number ?? 1 },
    close,
    async *rows(): AsyncGenerator<RawRow> {
      if (consumed) throw new Error('rows() já foi consumido');
      consumed = true;
      try {
        for (;;) {
          const next = await iterator.next();
          if (next.done) return;
          const cells = rowCells(next.value);
          if (isBlank(cells)) continue;
          const values: Record<string, CellValue> = Object.create(null);
          headers.forEach((h, i) => {
            values[h] = cells[i] ?? null;
          });
          yield { line: next.value.number, values };
        }
      } finally {
        await close();
      }
    },
  };
}
