/**
 * Modelo canônico de produto. Todos os readers/normalizadores convergem para
 * este formato e todos os writers partem dele.
 *
 * Unidades canônicas: peso em kg, dimensões em cm, preços em reais (2 casas).
 */
export interface Product {
  sku: string;
  parent_sku?: string;
  name?: string;
  description?: string;
  brand?: string;
  category?: string;
  price?: number;
  list_price?: number;
  cost_price?: number;
  stock?: number;
  ean?: string;
  ncm?: string;
  weight_kg?: number;
  height_cm?: number;
  width_cm?: number;
  length_cm?: number;
  active?: boolean;
  color?: string;
  size?: string;
  images?: string[];
}

export type ProductField = keyof Product;

export type FieldType = 'text' | 'price' | 'integer' | 'weight' | 'length' | 'boolean' | 'digits' | 'list';

export interface FieldSpec {
  type: FieldType;
  /** Rótulo usado em mensagens para humanos. */
  label: string;
}

/** Ordem aqui define a ordem de colunas nas saídas CSV. */
export const FIELD_SPECS: Readonly<Record<ProductField, FieldSpec>> = {
  sku: { type: 'text', label: 'SKU' },
  parent_sku: { type: 'text', label: 'SKU pai' },
  name: { type: 'text', label: 'nome' },
  description: { type: 'text', label: 'descrição' },
  brand: { type: 'text', label: 'marca' },
  category: { type: 'text', label: 'categoria' },
  price: { type: 'price', label: 'preço' },
  list_price: { type: 'price', label: 'preço de lista' },
  cost_price: { type: 'price', label: 'preço de custo' },
  stock: { type: 'integer', label: 'estoque' },
  ean: { type: 'digits', label: 'EAN' },
  ncm: { type: 'digits', label: 'NCM' },
  weight_kg: { type: 'weight', label: 'peso' },
  height_cm: { type: 'length', label: 'altura' },
  width_cm: { type: 'length', label: 'largura' },
  length_cm: { type: 'length', label: 'comprimento' },
  active: { type: 'boolean', label: 'ativo' },
  color: { type: 'text', label: 'cor' },
  size: { type: 'text', label: 'tamanho' },
  images: { type: 'list', label: 'imagens' },
};

export const PRODUCT_FIELDS = Object.keys(FIELD_SPECS) as ProductField[];

export function isProductField(value: string): value is ProductField {
  return Object.hasOwn(FIELD_SPECS, value);
}

/** Um produto agrupado com suas variações (RF06). */
export interface ProductGroup {
  sku: string;
  name?: string;
  description?: string;
  brand?: string;
  category?: string;
  ncm?: string;
  active?: boolean;
  variations: Product[];
}

export type CatalogEntry = Product | ProductGroup;

export function isProductGroup(entry: CatalogEntry): entry is ProductGroup {
  return Array.isArray((entry as ProductGroup).variations);
}
