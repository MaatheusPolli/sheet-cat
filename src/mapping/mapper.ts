import type { ProductField } from '../domain/product';
import type { CellValue, RawRow } from '../readers/types';

export type ColumnMapping = Partial<Record<ProductField, string>>;

export interface MappedRow {
  line: number;
  /** Valores crus por campo do produto. */
  fields: Partial<Record<ProductField, CellValue>>;
  /** Coluna de origem de cada campo (para mensagens de erro). */
  columns: ColumnMapping;
}

export function mapRow(row: RawRow, mapping: ColumnMapping): MappedRow {
  const fields: Partial<Record<ProductField, CellValue>> = {};
  for (const [field, header] of Object.entries(mapping) as Array<[ProductField, string]>) {
    fields[field] = Object.hasOwn(row.values, header) ? row.values[header] ?? null : null;
  }
  return { line: row.line, fields, columns: mapping };
}

export async function* mapRows(rows: AsyncIterable<RawRow>, mapping: ColumnMapping): AsyncGenerator<MappedRow> {
  for await (const row of rows) yield mapRow(row, mapping);
}
