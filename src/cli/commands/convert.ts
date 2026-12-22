import { extname, relative } from 'node:path';
import type { Command } from 'commander';
import type { ProductField } from '../../domain/product';
import { UsageError } from '../../errors';
import { OUTPUT_FORMATS, type OutputFormat, type Profile } from '../../mapping/profile';
import { processRows } from '../../pipeline';
import { createErrorReport, type ReportFormat } from '../../reporters/error-report';
import { createWriter } from '../../writers';
import { ExitCode, type CliContext } from '../context';
import { assertDistinctPaths, AtomicFile, nullSink } from '../output-file';
import {
  addMappingOptions,
  assertCanWrite,
  chooseMapping,
  describeSource,
  loadProfileRef,
  missingColumns,
  openInput,
  parseFieldOption,
  printSummary,
  reportMissingColumns,
  resolvePath,
  type MappingOptions,
} from '../shared';
import { formatInt, plural } from '../ui/format';
import { Progress } from '../ui/progress';

export interface ConvertOptions extends MappingOptions {
  out?: string;
  format?: string;
  report?: string;
  groupBy?: string | boolean;
  dryRun?: boolean;
  strict?: boolean;
  force?: boolean;
  quiet?: boolean;
}

export function resolveFormat(options: Pick<ConvertOptions, 'format' | 'out'>, profile: Profile): OutputFormat {
  if (options.format) {
    if (!(OUTPUT_FORMATS as readonly string[]).includes(options.format)) {
      throw new UsageError(`--format "${options.format}" inválido (use ${OUTPUT_FORMATS.join(', ')})`);
    }
    return options.format as OutputFormat;
  }
  if (profile.output === 'json' && options.out) {
    const extension = extname(options.out).toLowerCase();
    if (extension === '.csv') return 'csv';
    if (extension === '.ndjson' || extension === '.jsonl') return 'ndjson';
  }
  return profile.output;
}

export function resolveReportFormat(path: string): ReportFormat {
  return extname(path).toLowerCase() === '.json' ? 'json' : 'csv';
}

export function resolveGroupBy(option: string | boolean | undefined, profile: Profile): ProductField | undefined {
  if (option === false) return undefined;
  if (option === true) return 'parent_sku';
  if (typeof option === 'string') return parseFieldOption(option, '--group-by');
  return profile.group_by;
}

export async function runConvert(ctx: CliContext, input: string, options: ConvertOptions): Promise<number> {
  const c = ctx.colors;
  const profile = await loadProfileRef(ctx, options.map);
  const format = resolveFormat(options, profile);
  const groupBy = resolveGroupBy(options.groupBy, profile);
  const outPath = options.out ? resolvePath(ctx, options.out) : undefined;
  const reportPath = options.report ? resolvePath(ctx, options.report) : undefined;
  if (outPath && reportPath) await assertDistinctPaths(outPath, reportPath, '--out e --report não podem apontar para o mesmo arquivo');
  if (!options.dryRun) {
    const inputPath = resolvePath(ctx, input);
    for (const path of [outPath, reportPath]) {
      if (path) await assertDistinctPaths(inputPath, path, 'a saída e o relatório devem preservar a planilha de entrada');
    }
    if (outPath) assertCanWrite(outPath, options.force, 'arquivo de saída');
    if (reportPath) assertCanWrite(reportPath, options.force, 'relatório');
  }

  const source = await openInput(ctx, input, options);
  const files: AtomicFile[] = [];
  try {
    const mapping = await chooseMapping(ctx, source, profile, options);
    const missing = missingColumns(mapping, profile);
    if (missing.length) {
      reportMissingColumns(ctx, missing, profile);
      return ExitCode.Validation;
    }
    if (!options.quiet) {
      const grouping = groupBy ? ` · agrupando por ${groupBy}` : '';
      ctx.log(c.dim(`lendo ${input} (${describeSource(source)}) · perfil ${profile.name} → ${format}${grouping}`));
    }

    // Saída: nada no dry-run; arquivo atômico; ou stdout (bufferizado no --strict).
    let outFile: AtomicFile | undefined;
    if (!options.dryRun && (outPath || options.strict)) files.push((outFile = await AtomicFile.create(outPath)));
    const outStream = options.dryRun ? nullSink() : (outFile?.stream ?? ctx.io.stdout);
    let reportFile: AtomicFile | undefined;
    if (!options.dryRun && reportPath) files.push((reportFile = await AtomicFile.create(reportPath)));

    const progress = new Progress(ctx.io.stderr, c, !options.quiet);
    const summary = await processRows(source.rows(), {
      profile,
      mapping,
      groupBy,
      writer: createWriter(format, outStream),
      report: reportFile && createErrorReport(resolveReportFormat(reportPath!), reportFile.stream),
      onProgress: (s) => progress.update(s),
    });
    progress.done();

    const failed = Boolean(options.strict) && summary.errors > 0;
    const lines: string[] = [];
    if (options.dryRun) lines.push(c.dim('dry-run: nenhum arquivo foi gravado'));
    if (outFile) {
      if (failed) await outFile.discard();
      else if (outPath) {
        await outFile.commit(options.force);
        lines.push(`→ ${relative(ctx.io.cwd, outPath)} ${c.dim(`(${format}, ${plural(summary.written, 'entrada')})`)}`);
      } else await outFile.copyTo(ctx.io.stdout);
    }
    if (reportFile) {
      await reportFile.commit(options.force);
      lines.push(`→ ${relative(ctx.io.cwd, reportPath!)} ${c.dim(`(${plural(summary.errors + summary.warnings, 'problema')})`)}`);
    }
    if (failed) lines.push(c.red(`✖ --strict: ${formatInt(summary.errors)} erro(s) encontrados; a saída não foi gravada`));

    if (!options.quiet || failed) printSummary(ctx, summary, lines);
    return failed ? ExitCode.Validation : ExitCode.Ok;
  } finally {
    await Promise.all([source.close(), ...files.map((f) => f.discard())]);
  }
}

export function registerConvert(program: Command, ctx: CliContext, setExit: (code: number) => void): void {
  const cmd = program
    .command('convert')
    .description('converte a planilha em catálogo (JSON, CSV, VTEX ou Tray)')
    .argument('<planilha>', 'arquivo .csv, .tsv, .txt ou .xlsx')
    .option('-o, --out <arquivo>', 'arquivo de saída (padrão: stdout)')
    .option('-f, --format <formato>', `formato de saída: ${OUTPUT_FORMATS.join(', ')} (padrão: definido pelo perfil)`)
    .option('-r, --report <arquivo>', 'relatório de erros (.csv ou .json)')
    .option('--group-by [campo]', 'agrupa variações por um campo (padrão: parent_sku)')
    .option('--no-group-by', 'desativa o agrupamento definido no perfil')
    .option('--dry-run', 'processa e valida sem gravar nenhum arquivo')
    .option('--strict', 'falha (exit 1) e não grava a saída se houver qualquer erro')
    .option('--force', 'sobrescreve arquivos de saída existentes')
    .option('-q, --quiet', 'não exibe progresso nem resumo');
  addMappingOptions(cmd).action(async (input: string, options: ConvertOptions) => {
    setExit(await runConvert(ctx, input, options));
  });
}
