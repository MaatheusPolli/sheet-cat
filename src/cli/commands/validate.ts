import { relative } from 'node:path';
import type { Command } from 'commander';
import { FIELD_SPECS } from '../../domain/product';
import { processRows } from '../../pipeline';
import { createErrorReport } from '../../reporters/error-report';
import { SummaryCollector } from '../../reporters/summary';
import { ExitCode, type CliContext } from '../context';
import { assertDistinctPaths, AtomicFile } from '../output-file';
import {
  addMappingOptions,
  assertCanWrite,
  chooseMapping,
  describeSource,
  loadProfileRef,
  missingColumns,
  openInput,
  printSummary,
  reportMissingColumns,
  resolvePath,
  type MappingOptions,
} from '../shared';
import { plural } from '../ui/format';
import { Progress } from '../ui/progress';
import { resolveReportFormat } from './convert';

export interface ValidateOptions extends MappingOptions {
  report?: string;
  strict?: boolean;
  force?: boolean;
  json?: boolean;
  quiet?: boolean;
}

/** Valida a planilha sem gerar catálogo. Exit 1 se houver erros (ou avisos com --strict). */
export async function runValidate(ctx: CliContext, input: string, options: ValidateOptions): Promise<number> {
  const c = ctx.colors;
  const profile = await loadProfileRef(ctx, options.map);
  const reportPath = options.report ? resolvePath(ctx, options.report) : undefined;
  if (reportPath) {
    await assertDistinctPaths(resolvePath(ctx, input), reportPath, 'o relatório deve preservar a planilha de entrada');
    assertCanWrite(reportPath, options.force, 'relatório');
  }

  const source = await openInput(ctx, input, options);
  let reportFile: AtomicFile | undefined;
  try {
    const mapping = await chooseMapping(ctx, source, profile, options);
    const missing = missingColumns(mapping, profile);
    if (reportPath) reportFile = await AtomicFile.create(reportPath);
    const report = reportFile && createErrorReport(resolveReportFormat(reportPath!), reportFile.stream);
    if (missing.length) {
      const collector = new SummaryCollector();
      for (const field of missing) {
        const issue = {
          line: source.meta.headerLine,
          field,
          code: 'missing_column',
          severity: 'error',
          message: `coluna obrigatória para ${FIELD_SPECS[field].label} ausente`,
        } as const;
        collector.addIssue(issue);
        await report?.add(issue);
      }
      await report?.end();
      await reportFile?.commit(options.force);
      if (options.json) {
        ctx.out(JSON.stringify({ ok: false, ...collector.finish(), missingColumns: missing }, null, 2));
      } else {
        reportMissingColumns(ctx, missing, profile);
      }
      return ExitCode.Validation;
    }
    const quiet = options.quiet || options.json;
    if (!quiet) ctx.log(c.dim(`validando ${input} (${describeSource(source)}) · perfil ${profile.name}`));

    const progress = new Progress(ctx.io.stderr, c, !quiet);
    const summary = await processRows(source.rows(), {
      profile,
      mapping,
      report,
      onProgress: (s) => progress.update(s),
    });
    progress.done();
    if (reportFile) await reportFile.commit(options.force);

    const failed = summary.errors > 0 || (Boolean(options.strict) && summary.warnings > 0);
    if (options.json) {
      ctx.out(JSON.stringify({ ok: !failed, ...summary }, null, 2));
    } else if (!options.quiet || failed) {
      const lines = reportPath ? [`→ ${relative(ctx.io.cwd, reportPath)} ${c.dim(`(${plural(summary.errors + summary.warnings, 'problema')})`)}`] : [];
      printSummary(ctx, summary, lines);
    }
    return failed ? ExitCode.Validation : ExitCode.Ok;
  } finally {
    await Promise.all([source.close(), reportFile?.discard()]);
  }
}

export function registerValidate(program: Command, ctx: CliContext, setExit: (code: number) => void): void {
  const cmd = program
    .command('validate')
    .description('valida a planilha sem gerar catálogo (exit 1 se houver erros)')
    .argument('<planilha>', 'arquivo .csv, .tsv, .txt ou .xlsx')
    .option('-r, --report <arquivo>', 'relatório de erros (.csv ou .json)')
    .option('--strict', 'avisos também fazem a validação falhar')
    .option('--force', 'sobrescreve o relatório se ele já existir')
    .option('--json', 'imprime o resumo em JSON no stdout')
    .option('-q, --quiet', 'só exibe o resumo se houver falha');
  addMappingOptions(cmd).action(async (input: string, options: ValidateOptions) => {
    try {
      setExit(await runValidate(ctx, input, options));
    } catch (error) {
      if (!options.json) throw error;
      ctx.out(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 2));
      setExit(ExitCode.Usage);
    }
  });
}
