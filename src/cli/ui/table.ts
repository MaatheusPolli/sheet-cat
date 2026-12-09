import { stripAnsi } from './colors';

export interface TableOptions {
  /** Largura máxima de cada célula (texto é truncado com …). */
  maxCellWidth?: number;
  indent?: number;
}

function truncate(text: string, max: number): string {
  const plain = stripAnsi(text);
  if (plain.length <= max) return text;
  return `${plain.slice(0, Math.max(0, max - 1))}…`;
}

/** Tabela simples alinhada por espaços; a primeira linha é o cabeçalho. */
export function renderTable(rows: string[][], options: TableOptions = {}): string {
  const { maxCellWidth = 40, indent = 2 } = options;
  const cells = rows.map((row) => row.map((c) => truncate(c.replace(/\s*\n\s*/g, ' ⏎ '), maxCellWidth)));
  const widths: number[] = [];
  for (const row of cells) row.forEach((c, i) => (widths[i] = Math.max(widths[i] ?? 0, stripAnsi(c).length)));
  const pad = ' '.repeat(indent);
  return cells
    .map((row) => pad + row.map((c, i) => (i === row.length - 1 ? c : c + ' '.repeat(widths[i]! - stripAnsi(c).length))).join('  ').trimEnd())
    .join('\n');
}
