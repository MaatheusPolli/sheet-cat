import { stringify } from 'csv-stringify/sync';
import type { Writable } from 'node:stream';
import { isProductGroup, PRODUCT_FIELDS, type CatalogEntry, type Product } from '../domain/product';
import { endStream, writeChunk } from './stream';
import type { CatalogWriter } from './types';

/** Achata grupos em linhas: cada variação herda os campos comuns do pai. */
export function flattenEntry(entry: CatalogEntry): Product[] {
  if (!isProductGroup(entry)) return [entry];
  const { variations, sku, ...shared } = entry;
  return variations.map((v) => ({ ...shared, ...v, parent_sku: v.parent_sku ?? sku }));
}

function cell(value: Product[keyof Product]): string | number {
  if (value === undefined) return '';
  if (Array.isArray(value)) return value.join('|');
  return typeof value === 'number' ? value : String(value);
}

/** CSV plano com todas as colunas do modelo canônico. */
export function createCsvWriter(stream: Writable): CatalogWriter {
  let headerWritten = false;
  return {
    async write(entry) {
      let chunk = '';
      if (!headerWritten) {
        chunk += stringify([PRODUCT_FIELDS]);
        headerWritten = true;
      }
      chunk += stringify(flattenEntry(entry).map((p) => PRODUCT_FIELDS.map((f) => cell(p[f]))), { escape_formulas: true });
      await writeChunk(stream, chunk);
    },
    async end() {
      if (!headerWritten) await writeChunk(stream, stringify([PRODUCT_FIELDS]));
      await endStream(stream);
    },
  };
}
