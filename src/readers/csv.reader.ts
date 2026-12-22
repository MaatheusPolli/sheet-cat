import { parse } from 'csv-parse';
import iconv from 'iconv-lite';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { pipeline, type Readable } from 'node:stream';
import { assertEncoding, detectDelimiter, detectEncoding, isUtf8, uniqueHeaders } from './detect';
import type { CellValue, RawRow, ReadOptions, SheetSource } from './types';

const SAMPLE_SIZE = 64 * 1024;

async function readSample(path: string): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(SAMPLE_SIZE);
    const { bytesRead } = await handle.read(buffer, 0, SAMPLE_SIZE, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

interface ParsedRecord {
  record: string[];
  /** `empty_lines` = linhas em branco puladas até aqui. */
  info: { empty_lines: number };
}

function isBlank(record: string[]): boolean {
  return record.every((v) => v.trim() === '');
}

export async function openCsv(path: string, options: ReadOptions = {}): Promise<SheetSource> {
  const sample = await readSample(path);
  const encoding = options.encoding ? assertEncoding(options.encoding) : detectEncoding(sample);
  const delimiter = options.delimiter ?? detectDelimiter(iconv.decode(sample, encoding));

  const input = createReadStream(path);
  const parser = parse({
    delimiter,
    bom: true,
    info: true,
    relax_column_count: true,
    relax_quotes: true,
    skip_empty_lines: true,
  });
  const stages: Array<NodeJS.ReadableStream | NodeJS.WritableStream> = [input];
  if (!isUtf8(encoding)) stages.push(iconv.decodeStream(encoding));
  stages.push(parser);
  // Erros de qualquer etapa destroem o parser, e o iterador abaixo rejeita.
  pipeline(stages as unknown as [Readable, ...NodeJS.WritableStream[]], () => undefined);

  const records = (parser as AsyncIterable<ParsedRecord>)[Symbol.asyncIterator]();
  // Calcula a linha onde cada registro começa (campos entre aspas podem ter quebras de linha).
  let lastLine = 0;
  let lastEmpty = 0;
  const iterator = {
    async next(): Promise<IteratorResult<ParsedRecord & { line: number }>> {
      const next = await records.next();
      if (next.done) return next;
      const { info, record } = next.value;
      const line = lastLine + 1 + (info.empty_lines - lastEmpty);
      // O csv-parse conta CR e LF separadamente dentro de campos entre aspas.
      lastLine = line;
      for (const field of record) {
        if (/[\r\n]/.test(field)) lastLine += field.match(/\r\n|[\r\n]/g)!.length;
      }
      lastEmpty = info.empty_lines;
      return { done: false, value: { ...next.value, line } };
    },
    return: () => records.return?.(),
  };
  let header: (ParsedRecord & { line: number }) | undefined;
  for (;;) {
    const next = await iterator.next();
    if (next.done) break;
    if (!isBlank(next.value.record)) {
      header = next.value;
      break;
    }
  }
  const headers = uniqueHeaders(header?.record ?? []);
  let consumed = false;
  let closed = false;

  const close = async () => {
    if (closed) return;
    closed = true;
    await iterator.return?.();
    input.destroy();
  };

  return {
    headers,
    meta: { format: 'csv', encoding, delimiter, headerLine: header?.line ?? 1 },
    close,
    async *rows(): AsyncGenerator<RawRow> {
      if (consumed) throw new Error('rows() já foi consumido');
      consumed = true;
      try {
        for (;;) {
          const next = await iterator.next();
          if (next.done) return;
          const { record, line } = next.value;
          if (isBlank(record)) continue;
          const values: Record<string, CellValue> = Object.create(null);
          headers.forEach((h, i) => {
            values[h] = record[i] ?? null;
          });
          const row: RawRow = { line, values };
          if (options.checkColumns && record.length !== headers.length) {
            row.columnCount = { expected: headers.length, actual: record.length };
          }
          yield row;
        }
      } finally {
        await close();
      }
    },
  };
}
