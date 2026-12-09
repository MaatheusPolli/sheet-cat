import { FIELD_SPECS } from '../../domain/product';
import type { Rule, RuleIssue } from './types';

const PRICE_FIELDS = ['price', 'list_price', 'cost_price'] as const;

const brl = (n: number) => n.toFixed(2).replace('.', ',');

export const priceRule: Rule = (product) => {
  const issues: RuleIssue[] = [];
  for (const field of PRICE_FIELDS) {
    const value = product[field];
    if (value !== undefined && value < 0) {
      issues.push({ field, code: 'negative_price', severity: 'error', message: `${FIELD_SPECS[field].label} não pode ser negativo (${brl(value)})` });
    }
  }
  const { price, list_price } = product;
  if (price !== undefined && list_price !== undefined && price >= 0 && list_price >= 0 && list_price < price) {
    issues.push({
      field: 'list_price',
      code: 'list_price_below_price',
      severity: 'warning',
      message: `preço de lista (${brl(list_price)}) menor que o preço de venda (${brl(price)})`,
    });
  }
  return issues;
};
