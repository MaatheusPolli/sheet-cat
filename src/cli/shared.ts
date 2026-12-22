import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Command } from 'commander';
import { formatIssue } from '../domain/issue';
import { FIELD_SPECS, isProductField, type ProductField } from '../domain/product';
import { UsageError } from '../errors';
import { autoMap, type AutoMapResult } from '../mapping/auto-map';
import type { ColumnMapping } from '../mapping/mapper';
import { BUILTIN_PROFILES, loadProfile, resolveMapping, type Profile } from '../mapping/profile';
import { openSheet } from '../readers';
import { describeDelimiter } from '../readers/detect';
import type { SheetSource } from '../readers/types';
import { ISSUE_LABELS, type Summary } from '../reporters/summary';
import type { CliContext } from './context';
import { formatDuration, formatInt, plural } from './ui/format';
import { renderTable } from './ui/table';

export interface SourceOptions {
  sheet?: string;
  encoding?: string;
  delimiter?: string;
  checkColumns?: boolean;
}

export interface MappingOptions extends SourceOptions {
  map?: string;
  autoMap?: boolean;
  yes?: boolean;
}

export function addSourceOptions(cmd: Command): Command {
  return cmd
    .option('--sheet <aba>', 'aba do XLSX (nome ou número, padrão: a primeira)')
    .option('--encoding <encoding>', 'encoding do CSV (padrão: detectado)')
    .option('--delimiter <char>', 'delimitador do CSV (padrão: detectado; use "tab" para tabulação)');
}

export function addMappingOptions(cmd: Command): Command {
  return addSourceOptions(
    cmd
      .option('-m, --map <perfil>', `perfil de colunas: ${BUILTIN_PROFILES.join(', ')} ou caminho .yml`, 'generic')
      .option('--auto-map', 'detecta o mapeamento de colunas por similaridade (pede confirmação)')
      .option('--check-columns', 'rejeita linhas CSV com quantidade de campos diferente do cabeçalho')
      .option('-y, --yes', 'aceita as sugestões do --auto-map sem perguntar'),
  );
}

export function resolvePath(ctx: CliContext, path: string): string {
  return resolve(ctx.io.cwd, path);
}

export async function openInput(ctx: CliContext, input: string, options: SourceOptions): Promise<SheetSource> {
  const delimiter = options.delimiter === 'tab' || options.delimiter === '\\t' ? '\t' : options.delimiter;
  if (delimiter !== undefined && delimiter.length !== 1) {
    throw new UsageError(`delimitador inválido "${options.delimiter}": use um único caractere (ou "tab")`);
  }
  return openSheet(resolvePath(ctx, input), { sheet: options.sheet, encoding: options.encoding, delimiter, checkColumns: options.checkColumns });
}

export async function loadProfileRef(ctx: CliContext, ref = 'generic'): Promise<Profile> {
  const isBuiltin = (BUILTIN_PROFILES as readonly string[]).includes(ref);
  return loadProfile(isBuiltin ? ref : resolvePath(ctx, ref));
}

export function describeSource(source: SheetSource): string {
  const { meta } = source;
  if (meta.format === 'xlsx') return `XLSX · aba "${meta.sheet}"`;
  return `CSV · ${meta.encoding} · delimitador ${describeDelimiter(meta.delimiter ?? ',')}`;
}

export function parseFieldOption(value: string, flag: string): ProductField {
  if (!isProductField(value)) throw new UsageError(`${flag}: campo "${value}" não existe (campos: ${Object.keys(FIELD_SPECS).join(', ')})`);
  return value;
}

const percent = (score: number) => `${Math.round(score * 100)}%`;

export function renderAutoMap(ctx: CliContext, result: AutoMapResult): string {
  const c = ctx.colors;
  const rows = [[c.bold('Coluna'), c.bold('Campo'), c.bold('Confiança')]];
  for (const s of result.suggestions) {
    const field = s.field ? (s.ambiguous ? c.yellow(s.field) : c.green(s.field)) : c.dim('(ignorada)');
    const score = s.field ? `${percent(s.score)}${s.ambiguous ? c.yellow(' ⚠ confirmar') : ''}` : '';
    rows.push([s.header, field, score]);
  }
  return renderTable(rows);
}

const IGNORE = '__ignore__';

/** Resolve o mapeamento: perfil declarativo ou auto-map com confirmação (RF02/RF03). */
export async function chooseMapping(ctx: CliContext, source: SheetSource, profile: Profile, options: MappingOptions): Promise<ColumnMapping> {
  if (!options.autoMap) return resolveMapping(source.headers, profile).mapping;

  const result = autoMap(source.headers, profile.columns);
  ctx.log(ctx.colors.bold('Mapeamento sugerido:'));
  ctx.log(renderAutoMap(ctx, result));
  ctx.log();
  if (options.yes) return result.mapping;
  if (!ctx.interactive) {
    throw new UsageError('o --auto-map precisa de confirmação: rode em um terminal interativo ou passe --yes');
  }

  const byHeader = new Map<string, ProductField | undefined>(result.suggestions.map((s) => [s.header, s.field]));
  for (const s of result.suggestions.filter((x) => x.field && x.ambiguous)) {
    const choices = [
      { value: s.field!, label: s.field!, hint: `${percent(s.score)} — ${FIELD_SPECS[s.field!].label}` },
      ...s.alternatives.map((a) => ({ value: a.field, label: a.field, hint: `${percent(a.score)} — ${FIELD_SPECS[a.field].label}` })),
      { value: IGNORE, label: 'ignorar esta coluna' },
    ];
    const answer = await ctx.prompter.select<string>(`Coluna "${s.header}" corresponde a qual campo?`, choices, s.field);
    if (answer === undefined) throw new UsageError('mapeamento cancelado');
    if (answer === IGNORE) {
      byHeader.set(s.header, undefined);
      continue;
    }
    for (const [header, field] of byHeader) if (field === answer) byHeader.set(header, undefined);
    byHeader.set(s.header, answer as ProductField);
  }

  const mapping: ColumnMapping = {};
  for (const [header, field] of byHeader) if (field) mapping[field] = header;
  const confirmed = await ctx.prompter.confirm(`Usar este mapeamento (${plural(Object.keys(mapping).length, 'coluna')})?`, true);
  if (!confirmed) throw new UsageError('mapeamento cancelado');
  return mapping;
}

/** Colunas obrigatórias que não foram encontradas na planilha. */
export function missingColumns(mapping: ColumnMapping, profile: Profile): ProductField[] {
  const required = new Set<ProductField>(['sku', ...profile.required]);
  return [...required].filter((f) => !mapping[f] && profile.defaults[f] === undefined);
}

export function reportMissingColumns(ctx: CliContext, missing: ProductField[], profile: Profile): void {
  const c = ctx.colors;
  ctx.log(c.red(`✖ colunas obrigatórias não encontradas (perfil "${profile.name}"):`));
  for (const field of missing) {
    const aliases = (profile.columns[field] ?? []).slice(0, 5).map((a) => `"${a}"`);
    ctx.log(`  - ${FIELD_SPECS[field].label} (${field})${aliases.length ? c.dim(` — aceitos: ${aliases.join(', ')}…`) : ''}`);
  }
  ctx.log(c.dim('  dica: use --auto-map, ajuste os nomes ou crie um perfil com `sheet-cat init-profile --from <planilha>`'));
}

export function assertCanWrite(path: string, force: boolean | undefined, what: string): void {
  if (!force && existsSync(path)) {
    throw new UsageError(`${what} "${path}" já existe; use --force para sobrescrever (ou --dry-run para apenas validar)`);
  }
}

export function printSummary(ctx: CliContext, summary: Summary, lines: string[] = []): void {
  const c = ctx.colors;
  const icon = summary.rejected === 0 ? c.green('✔') : c.yellow('▲');
  ctx.log(`${icon} ${plural(summary.rows, 'linha')} processadas em ${formatDuration(summary.durationMs)}`);
  ctx.log(
    `  ${c.green(`${formatInt(summary.valid)} válidas`)} · ${summary.rejected ? c.red(`${formatInt(summary.rejected)} rejeitadas`) : '0 rejeitadas'} · ` +
      `${summary.warnings ? c.yellow(plural(summary.warnings, 'aviso')) : '0 avisos'}`,
  );
  for (const line of lines) ctx.log(`  ${line}`);

  const codes = Object.entries(summary.byCode).sort((a, b) => b[1] - a[1]);
  if (!codes.length) return;
  const total = summary.errors + summary.warnings;
  ctx.log();
  ctx.log(c.bold('Problemas por tipo:'));
  ctx.log(renderTable(codes.map(([code, n]) => [ISSUE_LABELS[code as keyof typeof ISSUE_LABELS], formatInt(n)])));
  ctx.log();
  ctx.log(c.bold(`Primeiros problemas${total > summary.samples.length ? ` (${summary.samples.length} de ${formatInt(total)})` : ''}:`));
  for (const issue of summary.samples) {
    const mark = issue.severity === 'error' ? c.red('✖') : c.yellow('⚠');
    ctx.log(`  ${mark} ${formatIssue(issue)}`);
  }
}
