import { basename, dirname, extname, relative } from 'node:path';
import type { Command } from 'commander';
import { FIELD_SPECS, PRODUCT_FIELDS, type ProductField } from '../../domain/product';
import { UsageError } from '../../errors';
import type { ColumnMapping } from '../../mapping/mapper';
import { BUILTIN_PROFILES, OUTPUT_FORMATS, parseProfile, profileToYaml, type OutputFormat, type ProfileInput } from '../../mapping/profile';
import { ExitCode, type CliContext } from '../context';
import { assertDistinctPaths, AtomicFile } from '../output-file';
import { addSourceOptions, assertCanWrite, chooseMapping, loadProfileRef, openInput, resolvePath, type SourceOptions } from '../shared';

export interface InitProfileOptions extends SourceOptions {
  from?: string;
  base?: string;
  name?: string;
  format?: string;
  yes?: boolean;
  force?: boolean;
}

function header(name: string, from?: string): string {
  return [
    `# Perfil SheetCat "${name}"${from ? ` — gerado a partir de ${from}` : ''}`.replace(/[\r\n\u0085\u2028\u2029]/g, ' '),
    '# Cada campo lista os nomes de coluna aceitos (sem diferenciar acento, caixa ou pontuação).',
    '# Campos: ' + PRODUCT_FIELDS.join(', '),
    '# Documentação: https://github.com/maatheuspolli/sheet-cat#perfis',
    '',
  ].join('\n');
}

function template(mapped: ColumnMapping): string {
  const lines = PRODUCT_FIELDS.filter((f) => !mapped[f]).map((f) => `#   ${f}: ["${FIELD_SPECS[f].label}"]`);
  return lines.length ? `\n# Outros campos disponíveis (descomente dentro de "columns"):\n${lines.join('\n')}\n` : '';
}

/** Cria um perfil YAML, opcionalmente a partir das colunas de uma planilha (RF10). */
export async function runInitProfile(ctx: CliContext, file: string, options: InitProfileOptions): Promise<number> {
  const target = resolvePath(ctx, file);
  if (!['.yml', '.yaml'].includes(extname(target).toLowerCase())) throw new UsageError('o perfil deve ter extensão .yml ou .yaml');
  assertCanWrite(target, options.force, 'perfil');
  if (options.format && !(OUTPUT_FORMATS as readonly string[]).includes(options.format)) {
    throw new UsageError(`--format "${options.format}" inválido (use ${OUTPUT_FORMATS.join(', ')})`);
  }

  const baseRef = options.base ?? 'generic';
  const base = await loadProfileRef(ctx, baseRef);
  const isBuiltin = (BUILTIN_PROFILES as readonly string[]).includes(baseRef);
  if (!isBuiltin) await assertDistinctPaths(target, resolvePath(ctx, baseRef), 'o perfil de saída deve preservar o perfil base');
  const name = options.name ?? basename(target, extname(target));

  let mapping: ColumnMapping = {};
  if (options.from) {
    const source = await openInput(ctx, options.from, options);
    try {
      mapping = await chooseMapping(ctx, source, base, { autoMap: true, yes: options.yes });
    } finally {
      await source.close();
    }
  }

  const columns: Partial<Record<ProductField, string[]>> = {};
  for (const field of PRODUCT_FIELDS) if (mapping[field]) columns[field] = [mapping[field]];
  const profile: ProfileInput = {
    name,
    extends: isBuiltin ? baseRef : relative(dirname(target), resolvePath(ctx, baseRef)) || baseRef,
    output: (options.format as OutputFormat | undefined) ?? base.output,
    required: base.required,
    ...(Object.keys(columns).length ? { columns } : {}),
  };
  parseProfile(profile, file, base); // sanidade: o perfil gerado precisa ser válido

  const output = await AtomicFile.create(target);
  try {
    output.stream.end(header(name, options.from) + profileToYaml(profile) + template(mapping));
    await output.commit(options.force);
  } finally {
    await output.discard();
  }
  const c = ctx.colors;
  ctx.log(`${c.green('✔')} perfil "${name}" gravado em ${relative(ctx.io.cwd, target)} ${c.dim(`(${Object.keys(columns).length} colunas mapeadas, herda de ${baseRef})`)}`);
  ctx.log(c.dim(`  use: sheet-cat convert ${options.from ?? '<planilha>'} --map ${relative(ctx.io.cwd, target)}`));
  return ExitCode.Ok;
}

export function registerInitProfile(program: Command, ctx: CliContext, setExit: (code: number) => void): void {
  const cmd = program
    .command('init-profile')
    .description('cria um perfil YAML de mapeamento de colunas')
    .argument('[arquivo]', 'arquivo do perfil a criar', 'sheet-cat.profile.yml')
    .option('--from <planilha>', 'sugere o mapeamento a partir das colunas desta planilha')
    .option('-b, --base <perfil>', `perfil herdado: ${BUILTIN_PROFILES.join(', ')} ou caminho .yml`, 'generic')
    .option('--name <nome>', 'nome do perfil (padrão: nome do arquivo)')
    .option('-f, --format <formato>', `formato de saída: ${OUTPUT_FORMATS.join(', ')}`)
    .option('-y, --yes', 'aceita as sugestões sem perguntar')
    .option('--force', 'sobrescreve o arquivo se ele já existir');
  addSourceOptions(cmd).action(async (file: string, options: InitProfileOptions) => {
    setExit(await runInitProfile(ctx, file, options));
  });
}
