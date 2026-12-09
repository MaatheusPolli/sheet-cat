import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import type { CatalogEntry, Product, ProductGroup } from '../../src/domain/product';
import { createWriter, flattenEntry, toTrayEntry, toVtexProduct } from '../../src/writers';
import { createErrorReport } from '../../src/reporters/error-report';
import type { ValidationIssue } from '../../src/domain/issue';

class Sink extends Writable {
  data = '';
  override _write(chunk: Buffer, _e: BufferEncoding, cb: () => void) {
    this.data += chunk.toString();
    cb();
  }
}

const simple: Product = { sku: 'CAN-1', name: 'Caneca', price: 35, list_price: 40, stock: 3, ean: '7891000100103', weight_kg: 0.35, height_cm: 10, active: true, images: ['a.jpg', 'b.jpg'] };
const group: ProductGroup = {
  sku: 'CAM-1',
  name: 'Camiseta',
  brand: 'Malha',
  category: 'Roupas > Camisetas',
  ncm: '61091000',
  variations: [
    { sku: 'CAM-1-P', parent_sku: 'CAM-1', name: 'Camiseta', price: 49.9, list_price: 69.9, stock: 2, color: 'Azul', size: 'P', weight_kg: 0.2 },
    { sku: 'CAM-1-M', parent_sku: 'CAM-1', name: 'Camiseta', price: 49.9, stock: 5, color: 'Azul', size: 'M', active: false },
  ],
};

async function write(format: Parameters<typeof createWriter>[0], entries: CatalogEntry[]): Promise<string> {
  const sink = new Sink();
  const writer = createWriter(format, sink);
  for (const e of entries) await writer.write(e);
  await writer.end();
  return sink.data;
}

describe('JSON writer', () => {
  it('escreve um array JSON válido item a item', async () => {
    const text = await write('json', [simple, group]);
    expect(JSON.parse(text)).toEqual([simple, group]);
    expect(text.startsWith('[\n  {\n    "sku"')).toBe(true);
  });

  it('array vazio', async () => {
    expect(await write('json', [])).toBe('[]\n');
  });
});

describe('CSV writer', () => {
  it('escapa texto interpretável como fórmula e preserva números negativos', async () => {
    const text = await write('csv', [{ sku: '+123', name: '=1+1', stock: -2 }]);
    expect(text.split('\n')[1]).toContain("'+123,,'=1+1,");
    expect(text.split('\n')[1]).toContain(',-2,');
  });
  it('achata grupos herdando campos do pai', () => {
    const rows = flattenEntry(group);
    expect(rows[0]).toMatchObject({ sku: 'CAM-1-P', parent_sku: 'CAM-1', brand: 'Malha', category: 'Roupas > Camisetas' });
  });

  it('escreve cabeçalho e linhas com listas separadas por |', async () => {
    const text = await write('csv', [simple, group]);
    const lines = text.trim().split('\n');
    expect(lines[0]).toBe('sku,parent_sku,name,description,brand,category,price,list_price,cost_price,stock,ean,ncm,weight_kg,height_cm,width_cm,length_cm,active,color,size,images');
    expect(lines[1]).toBe('CAN-1,,Caneca,,,,35,40,,3,7891000100103,,0.35,10,,,true,,,a.jpg|b.jpg');
    expect(lines).toHaveLength(4);
  });

  it('só cabeçalho quando não há produtos', async () => {
    expect((await write('csv', [])).split('\n')[0]).toMatch(/^sku,parent_sku/);
  });
});

describe('VTEX writer', () => {
  it('produto simples vira produto com um SKU (peso em gramas)', () => {
    expect(toVtexProduct(simple)).toEqual({
      RefId: 'CAN-1',
      Name: 'Caneca',
      IsActive: true,
      Skus: [
        {
          RefId: 'CAN-1',
          Name: 'Caneca',
          IsActive: true,
          Ean: '7891000100103',
          Price: 35,
          ListPrice: 40,
          Stock: 3,
          PackagedWeightKg: 350,
          PackagedHeight: 10,
          Images: [
            { Url: 'a.jpg', IsMain: true },
            { Url: 'b.jpg', IsMain: false },
          ],
        },
      ],
    });
  });

  it('grupo vira produto com SKUs e especificações', () => {
    const product = toVtexProduct(group);
    expect(product).toMatchObject({ RefId: 'CAM-1', Name: 'Camiseta', BrandName: 'Malha', CategoryPath: 'Roupas/Camisetas', TaxCode: '61091000', IsActive: true });
    expect(product.Skus.map((s) => [s.RefId, s.Name, s.IsActive])).toEqual([
      ['CAM-1-P', 'Camiseta - Azul / P', true],
      ['CAM-1-M', 'Camiseta - Azul / M', false],
    ]);
    expect(product.Skus[0]!.Specifications).toEqual([
      { Name: 'Cor', Value: 'Azul' },
      { Name: 'Tamanho', Value: 'P' },
    ]);
  });

  it('gera JSON pelo writer', async () => {
    expect(JSON.parse(await write('vtex', [group]))[0].Skus).toHaveLength(2);
  });
});

describe('Tray writer', () => {
  it('preço de lista maior vira price + promotional_price', () => {
    expect(toTrayEntry(simple)).toEqual({
      Product: {
        reference: 'CAN-1',
        name: 'Caneca',
        ean: '7891000100103',
        available: 1,
        price: 40,
        promotional_price: 35,
        weight: 350,
        height: 10,
        stock: 3,
        picture_source_1: 'a.jpg',
        picture_source_2: 'b.jpg',
      },
    });
  });

  it('grupo vira produto com variações e estoque somado', () => {
    const entry = toTrayEntry(group);
    expect(entry.Product).toMatchObject({ reference: 'CAM-1', ncm: '61091000', brand: 'Malha', stock: 7, price: 69.9, promotional_price: 49.9 });
    expect(entry.Variants).toEqual([
      { Variant: { reference: 'CAM-1-P', price: 69.9, promotional_price: 49.9, weight: 200, stock: 2, Sku: [{ type: 'Cor', value: 'Azul' }, { type: 'Tamanho', value: 'P' }] } },
      { Variant: { reference: 'CAM-1-M', price: 49.9, stock: 5, Sku: [{ type: 'Cor', value: 'Azul' }, { type: 'Tamanho', value: 'M' }] } },
    ]);
  });

  it('produto inativo e grupo inativo', async () => {
    expect(toTrayEntry({ sku: 'X', active: false }).Product.available).toBe(0);
    expect(toTrayEntry({ sku: 'G', active: false, variations: [{ sku: 'G-1' }] }).Product.available).toBe(0);
    expect(JSON.parse(await write('tray', [simple]))).toHaveLength(1);
  });
});

describe('relatório de erros', () => {
  const issue: ValidationIssue = { line: 42, field: 'ean', column: 'EAN', value: '789100', code: 'invalid_ean', severity: 'error', message: '"789100" não é um EAN-13 válido', sku: 'A' };
  const warning: ValidationIssue = { line: 43, field: 'list_price', code: 'list_price_below_price', severity: 'warning', message: 'x' };

  it('CSV', async () => {
    const sink = new Sink();
    const report = createErrorReport('csv', sink);
    await report.add(issue);
    await report.add(warning);
    await report.end();
    expect(sink.data).toBe(
      'linha,sku,campo,coluna,valor,severidade,codigo,motivo\n' +
        '42,A,ean,EAN,789100,erro,invalid_ean,"""789100"" não é um EAN-13 válido"\n' +
        '43,,list_price,,,aviso,list_price_below_price,x\n',
    );
  });

  it('JSON', async () => {
    const sink = new Sink();
    const report = createErrorReport('json', sink);
    await report.add(issue);
    await report.end();
    expect(JSON.parse(sink.data)).toEqual([{ linha: 42, sku: 'A', campo: 'ean', coluna: 'EAN', valor: '789100', severidade: 'erro', codigo: 'invalid_ean', motivo: '"789100" não é um EAN-13 válido' }]);
  });

  it('vazios', async () => {
    const csv = new Sink();
    const r1 = createErrorReport('csv', csv);
    await r1.end();
    expect(csv.data).toBe('linha,sku,campo,coluna,valor,severidade,codigo,motivo\n');
    const json = new Sink();
    const r2 = createErrorReport('json', json);
    await r2.end();
    expect(json.data).toBe('[]\n');
  });
});
