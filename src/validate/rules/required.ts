import { FIELD_SPECS, type ProductField } from '../../domain/product';
import type { Rule } from './types';

/** Campos obrigatórios definidos no perfil (o SKU tem regra própria). */
export function createRequiredRule(required: readonly ProductField[]): Rule {
  const fields = required.filter((f) => f !== 'sku');
  return (product, { invalidFields }) =>
    fields
      .filter((field) => product[field] === undefined && !invalidFields.has(field))
      .map((field) => ({
        field,
        code: 'required' as const,
        severity: 'error' as const,
        message: `${FIELD_SPECS[field].label} é obrigatório e está vazio`,
      }));
}
