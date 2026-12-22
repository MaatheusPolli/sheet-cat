import type { CatalogEntry, Product, ProductField } from './domain/product';
import { mapRow, type ColumnMapping } from './mapping/mapper';
import type { RawRow } from './readers/types';
import { SummaryCollector, type Summary } from './reporters/summary';
import type { ErrorReport } from './reporters/error-report';
import { groupVariations } from './transform/group-variations';
import { createValidator, type RowResult, type ValidatorProfile } from './validate/validator';
import type { CatalogWriter } from './writers/types';

export interface PipelineOptions {
  profile: ValidatorProfile;
  mapping: ColumnMapping;
  groupBy?: ProductField;
  /** Chamado para cada linha processada (válida ou não). */
  onResult?: (result: RowResult) => void | Promise<void>;
}

/**
 * Núcleo sem I/O: linhas cruas → mapeamento → normalização → validação →
 * agrupamento. Produz apenas as entradas válidas; os problemas saem via onResult.
 */
export async function* runPipeline(rows: AsyncIterable<RawRow>, options: PipelineOptions): AsyncGenerator<CatalogEntry> {
  const validator = createValidator(options.profile);
  async function* valid(): AsyncGenerator<Product> {
    for await (const row of rows) {
      const result: RowResult = row.columnCount
        ? {
            ok: false,
            line: row.line,
            issues: [{
              line: row.line,
              code: 'column_count',
              severity: 'error',
              columnCount: row.columnCount,
              message: `esperados ${row.columnCount.expected} campos, encontrados ${row.columnCount.actual}`,
            }],
          }
        : validator.validate(mapRow(row, options.mapping));
      await options.onResult?.(result);
      if (result.ok) yield result.product;
    }
  }
  if (options.groupBy) yield* groupVariations(valid(), options.groupBy);
  else yield* valid();
}

export interface ProcessOptions extends PipelineOptions {
  writer?: CatalogWriter;
  report?: ErrorReport;
  onProgress?: (summary: Summary) => void;
  /** A cada quantas linhas chamar onProgress. */
  progressEvery?: number;
}

/** Executa o pipeline completo, alimentando writer, relatório e resumo. */
export async function processRows(rows: AsyncIterable<RawRow>, options: ProcessOptions): Promise<Summary> {
  const collector = new SummaryCollector();
  const every = options.progressEvery ?? 1000;
  const entries = runPipeline(rows, {
    ...options,
    onResult: async (result) => {
      collector.add(result);
      if (options.report) {
        for (const issue of result.ok ? result.warnings : result.issues) await options.report.add(issue);
      }
      if (options.onProgress && collector.summary.rows % every === 0) options.onProgress(collector.summary);
      await options.onResult?.(result);
    },
  });
  for await (const entry of entries) {
    collector.summary.written++;
    await options.writer?.write(entry);
  }
  await options.writer?.end();
  await options.report?.end();
  return collector.finish();
}
