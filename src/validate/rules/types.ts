import type { IssueCode, Severity } from '../../domain/issue';
import type { Product, ProductField } from '../../domain/product';

/** Problema encontrado por uma regra, antes de receber linha/coluna. */
export interface RuleIssue {
  field: ProductField;
  code: IssueCode;
  severity: Severity;
  message: string;
}

export interface RuleContext {
  line: number;
  /** Campos que já falharam na normalização (não repetir erro). */
  invalidFields: ReadonlySet<ProductField>;
}

export type Rule = (product: Partial<Product>, context: RuleContext) => RuleIssue[];
