import { isProductGroup, type CatalogEntry, type Product } from '../domain/product';

/** Cada variação herda os campos comuns do pai. */
export function flattenEntry(entry: CatalogEntry): Product[] {
  if (!isProductGroup(entry)) return [entry];
  const { variations, sku, ...shared } = entry;
  return variations.map((variation) => ({ ...shared, ...variation, parent_sku: variation.parent_sku ?? sku }));
}
