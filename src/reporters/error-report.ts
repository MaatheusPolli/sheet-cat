import { stringify } from 'csv-stringify/sync';
import type { Writable } from 'node:stream';
import type { ValidationIssue } from '../domain/issue';
import { endStream, writeChunk } from '../writers/stream';

export type ReportFormat = 'csv' | 'json';

export const REPORT_COLUMNS = ['linha', 'sku', 'campo', 'coluna', 'valor', 'severidade', 'codigo', 'motivo'] as const;

export interface ErrorReport {
  add(issue: ValidationIssue): Promise<void>;
  end(): Promise<void>;
}

function toRecord(issue: ValidationIssue) {
  return {
    linha: issue.line,
    sku: issue.sku ?? '',
    campo: issue.field ?? '',
    coluna: issue.column ?? '',
    valor: issue.value ?? '',
    severidade: issue.severity === 'error' ? 'erro' : 'aviso',
    codigo: issue.code,
    motivo: issue.message,
    ...(issue.columnCount && { campos_esperados: issue.columnCount.expected, campos_encontrados: issue.columnCount.actual }),
  };
}

/** Relatório de linhas rejeitadas/avisos (RF08), escrito por streaming. */
export function createErrorReport(format: ReportFormat, stream: Writable): ErrorReport {
  let count = 0;
  return {
    async add(issue) {
      const record = toRecord(issue);
      if (format === 'csv') {
        const header = count === 0 ? stringify([REPORT_COLUMNS]) : '';
        await writeChunk(stream, header + stringify([REPORT_COLUMNS.map((c) => record[c])], { escape_formulas: true }));
      } else {
        await writeChunk(stream, `${count === 0 ? '[\n' : ',\n'}  ${JSON.stringify(record)}`);
      }
      count++;
    },
    async end() {
      if (format === 'csv') {
        if (count === 0) await writeChunk(stream, stringify([REPORT_COLUMNS]));
      } else {
        await writeChunk(stream, count === 0 ? '[]\n' : '\n]\n');
      }
      await endStream(stream);
    },
  };
}
