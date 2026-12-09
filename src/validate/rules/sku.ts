import type { Rule } from './types';

/**
 * SKU obrigatório e único no arquivo inteiro. A regra guarda estado (SKUs já
 * vistos), por isso cada validação deve criar a sua instância.
 */
export function createSkuRule(): Rule {
  const seen = new Map<string, number>();
  return (product, { line, invalidFields }) => {
    if (invalidFields.has('sku')) return [];
    const sku = product.sku;
    if (!sku) {
      return [{ field: 'sku', code: 'required', severity: 'error', message: 'SKU é obrigatório e está vazio' }];
    }
    const first = seen.get(sku);
    if (first !== undefined) {
      return [
        {
          field: 'sku',
          code: 'duplicate_sku',
          severity: 'error',
          message: `SKU "${sku}" duplicado (primeira ocorrência na linha ${first})`,
        },
      ];
    }
    seen.set(sku, line);
    return [];
  };
}
