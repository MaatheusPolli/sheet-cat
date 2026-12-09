import type { Writable } from 'node:stream';
import { isProductGroup, type CatalogEntry, type Product, type ProductGroup } from '../domain/product';
import { createJsonArrayWriter } from './json-array';
import type { CatalogWriter } from './types';

export interface VtexSku {
  RefId: string;
  Name: string;
  IsActive: boolean;
  Ean?: string;
  Price?: number;
  ListPrice?: number;
  CostPrice?: number;
  Stock?: number;
  /** Na VTEX o campo se chama "Kg", mas o valor padrão da loja é em gramas. */
  PackagedWeightKg?: number;
  PackagedHeight?: number;
  PackagedWidth?: number;
  PackagedLength?: number;
  Images?: Array<{ Url: string; IsMain: boolean }>;
  Specifications?: Array<{ Name: string; Value: string }>;
}

export interface VtexProduct {
  RefId: string;
  Name?: string;
  Description?: string;
  BrandName?: string;
  CategoryPath?: string;
  TaxCode?: string;
  IsActive: boolean;
  Skus: VtexSku[];
}

const grams = (kg: number | undefined) => (kg === undefined ? undefined : Math.round(kg * 1000));

function skuName(product: Product, group?: ProductGroup): string {
  const base = product.name ?? group?.name ?? product.sku;
  const variation = [product.color, product.size].filter(Boolean).join(' / ');
  return group && variation && !base.includes(variation) ? `${base} - ${variation}` : base;
}

function toSku(product: Product, group?: ProductGroup): VtexSku {
  const specs = [
    product.color && { Name: 'Cor', Value: product.color },
    product.size && { Name: 'Tamanho', Value: product.size },
  ].filter(Boolean) as VtexSku['Specifications'];
  return prune({
    RefId: product.sku,
    Name: skuName(product, group),
    IsActive: product.active ?? group?.active ?? true,
    Ean: product.ean,
    Price: product.price,
    ListPrice: product.list_price,
    CostPrice: product.cost_price,
    Stock: product.stock,
    PackagedWeightKg: grams(product.weight_kg),
    PackagedHeight: product.height_cm,
    PackagedWidth: product.width_cm,
    PackagedLength: product.length_cm,
    Images: product.images?.map((Url, i) => ({ Url, IsMain: i === 0 })),
    Specifications: specs?.length ? specs : undefined,
  });
}

function prune<T extends object>(obj: T): T {
  for (const key of Object.keys(obj) as Array<keyof T>) if (obj[key] === undefined) delete obj[key];
  return obj;
}

/** Converte para o formato da Catalog API da VTEX (produto com SKUs). */
export function toVtexProduct(entry: CatalogEntry): VtexProduct {
  const group = isProductGroup(entry) ? entry : undefined;
  const base = group ?? (entry as Product);
  return prune({
    RefId: base.sku,
    Name: base.name,
    Description: base.description,
    BrandName: base.brand,
    CategoryPath: base.category?.replace(/\s*[>»]\s*/g, '/'),
    TaxCode: base.ncm,
    IsActive: base.active ?? true,
    Skus: group ? group.variations.map((v) => toSku(v, group)) : [toSku(entry as Product)],
  });
}

export function createVtexWriter(stream: Writable): CatalogWriter {
  return createJsonArrayWriter(stream, toVtexProduct);
}
