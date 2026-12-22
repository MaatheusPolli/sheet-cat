import type { ValidationIssue } from '../domain/issue';
import { PRODUCT_FIELDS, type Product, type ProductField } from '../domain/product';
import type { MappedRow } from '../mapping/mapper';
import type { Profile } from '../mapping/profile';
import { normalizeField, type FieldValue } from '../normalize';
import { cellToString } from '../normalize/text';
import { isEmptyCell } from '../normalize/types';
import type { CellValue } from '../readers/types';
import { eanRule } from './rules/ean';
import { ncmRule } from './rules/ncm';
import { priceRule } from './rules/price';
import { createRequiredRule } from './rules/required';
import { createSkuRule } from './rules/sku';
import type { Rule } from './rules/types';

export type RowResult =
  | { ok: true; line: number; product: Product; warnings: ValidationIssue[] }
  | { ok: false; line: number; sku?: string; issues: ValidationIssue[] };

export interface Validator {
  validate(row: MappedRow): RowResult;
}

export type ValidatorProfile = Pick<Profile, 'required' | 'defaults' | 'units'>;

/**
 * Normaliza e valida linha a linha. Erros são acumulados (nunca lançados):
 * cada linha vira um produto válido ou uma lista de problemas.
 */
export function createValidator(profile: ValidatorProfile, extraRules: Rule[] = []): Validator {
  const rules: Rule[] = [createSkuRule(), createRequiredRule(profile.required), eanRule, ncmRule, priceRule, ...extraRules];
  const normalizeOptions = { weightUnit: profile.units.weight, lengthUnit: profile.units.length };

  return {
    validate(row) {
      const product: Partial<Record<ProductField, FieldValue>> = {};
      const issues: Array<ValidationIssue & { field: ProductField }> = [];
      const invalidFields = new Set<ProductField>();
      const rawValue = (field: ProductField): CellValue | undefined => {
        const raw = row.fields[field];
        return raw === undefined || isEmptyCell(raw) ? profile.defaults[field] : raw;
      };

      for (const field of PRODUCT_FIELDS) {
        const raw = rawValue(field);
        if (raw === undefined) continue;
        const result = normalizeField(field, raw, normalizeOptions);
        if (result.ok) {
          if (result.value !== undefined) product[field] = result.value;
        } else {
          invalidFields.add(field);
          issues.push({
            line: row.line,
            field,
            column: row.columns[field],
            value: cellToString(raw),
            code: 'invalid_format',
            severity: 'error',
            message: result.message,
          });
        }
      }

      const candidate = product as Partial<Product>;
      for (const rule of rules) {
        for (const issue of rule(candidate, { line: row.line, invalidFields })) {
          const raw = rawValue(issue.field);
          issues.push({
            line: row.line,
            column: row.columns[issue.field],
            value: raw === undefined ? undefined : cellToString(raw),
            ...issue,
          });
        }
      }

      const sku = candidate.sku;
      if (sku) for (const issue of issues) issue.sku = sku;
      issues.sort((a, b) => PRODUCT_FIELDS.indexOf(a.field) - PRODUCT_FIELDS.indexOf(b.field));

      if (issues.some((i) => i.severity === 'error')) return { ok: false, line: row.line, sku, issues };
      return { ok: true, line: row.line, product: candidate as Product, warnings: issues };
    },
  };
}

export { ean13CheckDigit, isValidEan13 } from './rules/ean';
export type { Rule, RuleContext, RuleIssue } from './rules/types';
