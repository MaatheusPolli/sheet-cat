import { describe, expect, it } from 'vitest';
import type { CatalogEntry, Product } from '../../src/domain/product';
import { isProductGroup } from '../../src/domain/product';
import { groupVariations } from '../../src/transform/group-variations';

async function collect(products: Product[], field?: Parameters<typeof groupVariations>[1]): Promise<CatalogEntry[]> {
  const out: CatalogEntry[] = [];
  for await (const e of groupVariations(products, field)) out.push(e);
  return out;
}

describe('groupVariations', () => {
  it('agrupa por SKU pai preservando a ordem da primeira ocorrência', async () => {
    const entries = await collect([
      { sku: 'A-1', parent_sku: 'A', name: 'Camiseta', brand: 'M' },
      { sku: 'B' },
      { sku: 'A-2', parent_sku: 'A', name: 'Camiseta' },
    ]);
    expect(entries).toEqual([
      { sku: 'A', name: 'Camiseta', brand: 'M', variations: [{ sku: 'A-1', parent_sku: 'A', name: 'Camiseta', brand: 'M' }, { sku: 'A-2', parent_sku: 'A', name: 'Camiseta' }] },
      { sku: 'B' },
    ]);
    expect(isProductGroup(entries[0]!)).toBe(true);
    expect(isProductGroup(entries[1]!)).toBe(false);
  });

  it('linha "pai" explícita vira a base do grupo, mesmo depois das variações', async () => {
    const entries = await collect([
      { sku: 'A-1', parent_sku: 'A', name: 'Variação' },
      { sku: 'A', name: 'Produto Pai', category: 'Roupas', active: true },
    ]);
    expect(entries).toEqual([{ sku: 'A', name: 'Produto Pai', category: 'Roupas', active: true, variations: [{ sku: 'A-1', parent_sku: 'A', name: 'Variação' }] }]);
  });

  it('agrupa por outro campo', async () => {
    const entries = await collect(
      [
        { sku: '1', name: 'X', color: 'azul' },
        { sku: '2', name: 'X', color: 'verde' },
      ],
      'name',
    );
    expect(entries).toHaveLength(1);
    expect((entries[0] as { variations: Product[] }).variations).toHaveLength(2);
  });

  it('agrupa por campo lista', async () => {
    const entries = await collect([
      { sku: '1', images: ['a', 'b'] },
      { sku: '2', images: ['a', 'b'] },
    ], 'images');
    expect(entries[0]).toMatchObject({ sku: 'a|b' });
  });
});
