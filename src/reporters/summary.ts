import type { IssueCode, ValidationIssue } from '../domain/issue';
import type { RowResult } from '../validate/validator';

export interface Summary {
  rows: number;
  valid: number;
  rejected: number;
  errors: number;
  warnings: number;
  /** Entradas escritas na saída (grupos contam como uma). */
  written: number;
  byCode: Partial<Record<IssueCode, number>>;
  /** Primeiros problemas encontrados, para exibir no console. */
  samples: ValidationIssue[];
  durationMs: number;
}

export class SummaryCollector {
  private readonly started = Date.now();
  readonly summary: Summary = { rows: 0, valid: 0, rejected: 0, errors: 0, warnings: 0, written: 0, byCode: {}, samples: [], durationMs: 0 };

  constructor(private readonly maxSamples = 10) {}

  add(result: RowResult): void {
    const s = this.summary;
    s.rows++;
    const issues = result.ok ? result.warnings : result.issues;
    if (result.ok) s.valid++;
    else s.rejected++;
    for (const issue of issues) {
      this.addIssue(issue);
    }
  }

  addIssue(issue: ValidationIssue): void {
    const s = this.summary;
    if (issue.severity === 'error') s.errors++;
    else s.warnings++;
    s.byCode[issue.code] = (s.byCode[issue.code] ?? 0) + 1;
    if (s.samples.length < this.maxSamples) s.samples.push(issue);
  }

  finish(): Summary {
    this.summary.durationMs = Date.now() - this.started;
    return this.summary;
  }
}

export const ISSUE_LABELS: Record<IssueCode, string> = {
  required: 'campo obrigatório vazio',
  invalid_format: 'formato inválido',
  duplicate_sku: 'SKU duplicado',
  invalid_ean: 'EAN inválido',
  invalid_ncm: 'NCM inválido',
  negative_price: 'preço negativo',
  list_price_below_price: 'preço de lista menor que o de venda',
  missing_column: 'coluna obrigatória ausente',
  column_count: 'quantidade de campos divergente',
};
