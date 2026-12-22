import type { ProductField } from './product';

export type Severity = 'error' | 'warning';

export type IssueCode =
  | 'required'
  | 'invalid_format'
  | 'duplicate_sku'
  | 'invalid_ean'
  | 'invalid_ncm'
  | 'negative_price'
  | 'column_count'
  | 'list_price_below_price'
  | 'missing_column';

export interface ValidationIssue {
  /** Linha na planilha original (1 = cabeçalho). */
  line: number;
  field?: ProductField;
  /** Contagens disponíveis para problemas estruturais do CSV. */
  columnCount?: { expected: number; actual: number };
  /** Nome da coluna original da planilha, quando houver. */
  column?: string;
  value?: string;
  code: IssueCode;
  severity: Severity;
  message: string;
  sku?: string;
}

/** Formata a mensagem no padrão: linha 42, coluna "EAN": ... */
export function formatIssue(issue: ValidationIssue): string {
  const where = issue.column ? `, coluna "${issue.column}"` : issue.field ? `, campo ${issue.field}` : '';
  return `linha ${issue.line}${where}: ${issue.message}`;
}
