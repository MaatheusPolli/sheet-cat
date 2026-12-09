import type { Writable } from 'node:stream';
import { isProductGroup, type CatalogEntry, type Product } from '../domain/product';
import { createJsonArrayWriter } from './json-array';
import type { CatalogWriter } from './types';

type TrayFields = Record<string, string | number | undefined | Array<{ type: string; value: string }>>;

export interface TrayEntry {
  Product: TrayFields;
  Variants?: Array<{ Variant: TrayFields }>;
}

const grams = (kg: number | undefined) => (kg === undefined ? undefined : Math.round(kg * 1000));

function prune(obj: TrayFields): TrayFields {
  for (const key of Object.keys(obj)) if (obj[key] === undefined) delete obj[key];
  return obj;
}

/** Na Tray, `price` é o preço cheio e `promotional_price` o preço "por". */
function prices(p: Product): TrayFields {
  if (p.list_price !== undefined && p.price !== undefined && p.list_price > p.price) {
    return { price: p.list_price, promotional_price: p.price, cost_price: p.cost_price };
  }
  return { price: p.price, cost_price: p.cost_price };
}

function pictures(p: Product): TrayFields {
  const out: TrayFields = {};
  (p.images ?? []).slice(0, 6).forEach((url, i) => {
    out[`picture_source_${i + 1}`] = url;
  });
  return out;
}

function logistics(p: Product): TrayFields {
  return { weight: grams(p.weight_kg), height: p.height_cm, width: p.width_cm, length: p.length_cm, stock: p.stock };
}

/** Converte para o formato da API de produtos/variações da Tray. */
export function toTrayEntry(entry: CatalogEntry): TrayEntry {
  if (!isProductGroup(entry)) {
    return {
      Product: prune({
        reference: entry.sku,
        name: entry.name,
        description: entry.description,
        ean: entry.ean,
        ncm: entry.ncm,
        brand: entry.brand,
        category_name: entry.category,
        available: entry.active === false ? 0 : 1,
        ...prices(entry),
        ...logistics(entry),
        ...pictures(entry),
      }),
    };
  }
  const first = entry.variations[0]!;
  return {
    Product: prune({
      reference: entry.sku,
      name: entry.name,
      description: entry.description,
      ncm: entry.ncm,
      brand: entry.brand,
      category_name: entry.category,
      available: entry.active === false ? 0 : 1,
      ...prices(first),
      ...logistics(first),
      stock: entry.variations.reduce((sum, v) => sum + (v.stock ?? 0), 0),
      ...pictures(first),
    }),
    Variants: entry.variations.map((v) => {
      const sku = [v.color && { type: 'Cor', value: v.color }, v.size && { type: 'Tamanho', value: v.size }].filter(Boolean) as Array<{
        type: string;
        value: string;
      }>;
      return {
        Variant: prune({
          reference: v.sku,
          ean: v.ean,
          ...prices(v),
          ...logistics(v),
          ...pictures(v),
          Sku: sku.length ? sku : undefined,
        }),
      };
    }),
  };
}

export function createTrayWriter(stream: Writable): CatalogWriter {
  return createJsonArrayWriter(stream, toTrayEntry);
}
