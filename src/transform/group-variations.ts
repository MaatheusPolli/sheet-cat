import type { CatalogEntry, Product, ProductField, ProductGroup } from '../domain/product';

type Slot = { kind: 'single'; product: Product } | { kind: 'group'; key: string };

function keyOf(product: Product, field: ProductField): string | undefined {
  const value = product[field];
  if (value === undefined || value === '') return undefined;
  return Array.isArray(value) ? value.join('|') : String(value);
}

function buildGroup(key: string, variations: Product[], parent?: Product): ProductGroup {
  const base = parent ?? variations[0]!;
  const group: ProductGroup = { sku: key, variations };
  for (const field of ['name', 'description', 'brand', 'category', 'ncm', 'active'] as const) {
    if (base[field] !== undefined) (group as unknown as Record<string, unknown>)[field] = base[field];
  }
  return group;
}

/**
 * Agrupa variações pelo campo informado (padrão `parent_sku`), preservando a
 * ordem da primeira ocorrência. Uma linha sem SKU pai cujo SKU é o SKU pai de
 * outras vira a base do grupo (nome, marca, categoria...).
 *
 * Observação: agrupar exige conhecer todas as linhas, então os produtos válidos
 * ficam em memória até o fim da leitura.
 */
export async function* groupVariations(products: AsyncIterable<Product> | Iterable<Product>, field: ProductField = 'parent_sku'): AsyncGenerator<CatalogEntry> {
  const slots: Slot[] = [];
  const groups = new Map<string, Product[]>();
  for await (const product of products) {
    const key = keyOf(product, field);
    if (key === undefined) {
      slots.push({ kind: 'single', product });
      continue;
    }
    const existing = groups.get(key);
    if (existing) existing.push(product);
    else {
      groups.set(key, [product]);
      slots.push({ kind: 'group', key });
    }
  }

  const parents = new Map<string, Product>();
  for (const slot of slots) {
    if (slot.kind === 'single' && groups.has(slot.product.sku) && !parents.has(slot.product.sku)) {
      parents.set(slot.product.sku, slot.product);
    }
  }

  const emitted = new Set<string>();
  for (const slot of slots) {
    const key = slot.kind === 'group' ? slot.key : parents.get(slot.product.sku) === slot.product ? slot.product.sku : undefined;
    if (key === undefined) {
      yield (slot as { product: Product }).product;
      continue;
    }
    if (emitted.has(key)) continue;
    emitted.add(key);
    yield buildGroup(key, groups.get(key)!, parents.get(key));
  }
}
