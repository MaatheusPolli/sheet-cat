import { basename } from 'node:path';
import type { Command } from 'commander';
import type { ProductField } from '../../domain/product';
import { UsageError } from '../../errors';
import { autoMap } from '../../mapping/auto-map';
import { resolveMapping } from '../../mapping/profile';
import { cellToString } from '../../normalize/text';
import type { RawRow } from '../../readers/types';
import { ExitCode, type CliContext } from '../context';
import { addSourceOptions, describeSource, loadProfileRef, openInput, type SourceOptions } from '../shared';
import { renderTable } from '../ui/table';

export interface InspectOptions extends SourceOptions {
  rows?: string;
  map?: string;
  autoMap?: boolean;
  json?: boolean;
}

interface ColumnInfo {
  index: number;
  name: string;
  field?: ProductField;
  score?: number;
}

/** Mostra formato, colunas (e a qual campo cada uma mapeia) e uma amostra de linhas. */
export async function runInspect(ctx: CliContext, input: string, options: InspectOptions): Promise<number> {
  const limit = Number(options.rows ?? 5);
  if (!Number.isInteger(limit) || limit < 0) throw new UsageError(`--rows "${options.rows}" inválido: use um inteiro ≥ 0`);
  const profile = await loadProfileRef(ctx, options.map);
  const source = await openInput(ctx, input, options);
  const sample: RawRow[] = [];
  try {
    if (limit > 0) {
      for await (const row of source.rows()) {
        sample.push(row);
        if (sample.length >= limit) break;
      }
    }
  } finally {
    await source.close();
  }

  const columns: ColumnInfo[] = source.headers.map((name, i) => ({ index: i + 1, name }));
  if (options.autoMap) {
    const result = autoMap(source.headers, profile.columns);
    result.suggestions.forEach((s, i) => Object.assign(columns[i]!, { field: s.field, score: s.field ? s.score : undefined }));
  } else {
    const { mapping } = resolveMapping(source.headers, profile);
    for (const [field, header] of Object.entries(mapping) as Array<[ProductField, string]>) {
      columns.find((col) => col.name === header)!.field = field;
    }
  }

  if (options.json) {
    const { meta } = source;
    ctx.out(
      JSON.stringify(
        {
          file: input,
          ...meta,
          profile: profile.name,
          columns,
          sample: sample.map((r) => ({ line: r.line, values: Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k, cellToString(v)])) })),
        },
        null,
        2,
      ),
    );
    return ExitCode.Ok;
  }

  const c = ctx.outColors;
  ctx.out(`${c.bold(basename(input))} ${c.dim(`— ${describeSource(source)}`)}`);
  if (source.meta.sheets && source.meta.sheets.length > 1) ctx.out(c.dim(`abas: ${source.meta.sheets.join(', ')}`));
  ctx.out();
  ctx.out(c.bold(`Colunas (${columns.length})`) + c.dim(` — mapeamento pelo perfil "${profile.name}"${options.autoMap ? ' (auto-map)' : ''}`));
  const firstValue = (name: string) => cellToString(sample.find((r) => cellToString(r.values[name] ?? null).trim() !== '')?.values[name] ?? null);
  ctx.out(
    renderTable([
      [c.bold('#'), c.bold('Coluna'), c.bold('Campo'), c.bold('Exemplo')],
      ...columns.map((col) => [
        String(col.index),
        col.name,
        col.field ? c.green(col.field) + (col.score !== undefined ? c.dim(` ${Math.round(col.score * 100)}%`) : '') : c.dim('—'),
        c.dim(firstValue(col.name).trim()),
      ]),
    ]),
  );
  if (sample.length) {
    ctx.out();
    ctx.out(c.bold(`Amostra (${sample.length} ${sample.length === 1 ? 'linha' : 'linhas'})`));
    ctx.out(
      renderTable(
        [[c.bold('linha'), ...source.headers.map((h) => c.bold(h))], ...sample.map((r) => [String(r.line), ...source.headers.map((h) => cellToString(r.values[h] ?? null).trim())])],
        { maxCellWidth: 24 },
      ),
    );
  }
  return ExitCode.Ok;
}

export function registerInspect(program: Command, ctx: CliContext, setExit: (code: number) => void): void {
  const cmd = program
    .command('inspect')
    .description('mostra colunas, mapeamento e uma amostra da planilha')
    .argument('<planilha>', 'arquivo .csv, .tsv, .txt ou .xlsx')
    .option('-n, --rows <n>', 'quantidade de linhas de amostra', '5')
    .option('-m, --map <perfil>', 'perfil usado para mostrar o mapeamento', 'generic')
    .option('--auto-map', 'mostra o mapeamento sugerido por similaridade')
    .option('--json', 'saída em JSON');
  addSourceOptions(cmd).action(async (input: string, options: InspectOptions) => {
    setExit(await runInspect(ctx, input, options));
  });
}
