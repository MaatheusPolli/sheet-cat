import { isDeepStrictEqual } from 'node:util';
import { PRODUCT_FIELDS, type CatalogEntry, type Product, type ProductField } from '../domain/product';
import { UsageError } from '../errors';
import { flattenEntry } from './flatten-entry';

type CatalogValue = Exclude<Product[ProductField], undefined>;

interface FieldChange {
  field: ProductField;
  before: CatalogValue | null;
  after: CatalogValue | null;
}

export interface CatalogComparison {
  added: string[];
  removed: string[];
  changed: Array<{ sku: string; fields: ProductField[]; changes?: FieldChange[] }>;
  unchanged: number;
}

export type CatalogEntries = Iterable<CatalogEntry> | AsyncIterable<CatalogEntry>;
export interface CompareOptions {
  details?: boolean;
  fields?: readonly ProductField[];
}

export async function* catalogProducts(entries: CatalogEntries): AsyncGenerator<Product> {
  for await (const entry of entries) yield* flattenEntry(entry);
}

export function duplicateSku(sku: string, catalog: 'anterior' | 'atual'): UsageError {
  return new UsageError(`SKU duplicado em catálogo ${catalog}: "${sku}"`);
}

async function* uniqueProducts(entries: CatalogEntries, catalog: 'anterior' | 'atual'): AsyncGenerator<Product> {
  const seen = new Set<string>();
  for await (const product of catalogProducts(entries)) {
    if (seen.has(product.sku)) throw duplicateSku(product.sku, catalog);
    seen.add(product.sku);
    yield product;
  }
}

export function compareProduct(oldProduct: Product, newProduct: Product, options: CompareOptions): CatalogComparison['changed'][number] | undefined {
  const fields = (options.fields ?? PRODUCT_FIELDS).filter((field) => !isDeepStrictEqual(oldProduct[field], newProduct[field]));
  if (fields.length === 0) return undefined;
  return {
    sku: newProduct.sku,
    fields,
    ...(options.details && {
      changes: fields.map((field) => ({ field, before: oldProduct[field] ?? null, after: newProduct[field] ?? null })),
    }),
  };
}

export async function compareCatalogs(
  before: CatalogEntries,
  after: CatalogEntries,
  options: CompareOptions = {},
): Promise<CatalogComparison> {
  const previous = new Map<string, Product>();
  for await (const product of uniqueProducts(before, 'anterior')) previous.set(product.sku, product);
  const result: CatalogComparison = { added: [], removed: [], changed: [], unchanged: 0 };
  for await (const newProduct of uniqueProducts(after, 'atual')) {
    const { sku } = newProduct;
    const oldProduct = previous.get(sku);
    if (!oldProduct) result.added.push(sku);
    else {
      previous.delete(sku);
      const change = compareProduct(oldProduct, newProduct, options);
      if (change) result.changed.push(change);
      else result.unchanged++;
    }
  }
  result.added.sort();
  result.removed = [...previous.keys()].sort();
  result.changed.sort((a, b) => a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0);
  return result;
}
