import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import type { Command } from 'commander';
import { z } from 'zod';
import { FIELD_SPECS, PRODUCT_FIELDS, type CatalogEntry, type ProductField } from '../../domain/product';
import { UsageError } from '../../errors';
import { formatZodError } from '../../mapping/profile';
import { compareCatalogs } from '../../transform/compare-catalogs';
import { compareOnDisk, type ComparisonView } from '../../transform/compare-on-disk';
import { writeChunk } from '../../writers/stream';
import { ExitCode, type CliContext } from '../context';
import { parseFieldOption, resolvePath } from '../shared';

const schemas = {
  text: z.string(),
  digits: z.string(),
  price: z.number(),
  integer: z.number().int(),
  weight: z.number(),
  length: z.number(),
  boolean: z.boolean(),
  list: z.array(z.string()),
};
const sku = z.string().trim().min(1);
const product = z.strictObject({
  ...Object.fromEntries(Object.entries(FIELD_SPECS).map(([field, spec]) => [field, schemas[spec.type].optional()])),
  sku,
});
const group = z.strictObject({
  sku,
  name: z.string().optional(),
  description: z.string().optional(),
  brand: z.string().optional(),
  category: z.string().optional(),
  ncm: z.string().optional(),
  active: z.boolean().optional(),
  variations: z.array(product).min(1),
});
const catalog = z.array(z.union([product, group]));

async function* readLines(path: string): AsyncGenerator<string> {
  let pending = '';
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop()!;
    yield* lines;
  }
  if (pending) yield pending;
}

async function* readEntries(path: string): AsyncGenerator<CatalogEntry> {
  const extension = extname(path).toLowerCase();
  if (extension !== '.ndjson' && extension !== '.jsonl') {
    yield* await readCatalog(path);
    return;
  }
  let lineNumber = 0;
  try {
    for await (const line of readLines(path)) {
      lineNumber++;
      const text = line.trim();
      if (!text) continue;
      const parsed = catalog.element.safeParse(JSON.parse(text));
      if (!parsed.success) throw new Error(formatZodError(parsed.error));
      yield parsed.data;
    }
  } catch (error) {
    const location = lineNumber ? ` na linha ${lineNumber}` : '';
    throw new UsageError(`não foi possível ler "${path}"${location}: ${(error as Error).message}`);
  }
}

async function readCatalog(path: string): Promise<CatalogEntry[]> {
  let data: unknown;
  try {
    const text = await readFile(path, 'utf8');
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new UsageError(`não foi possível ler "${path}": ${(error as Error).message}`);
  }
  const parsed = catalog.safeParse(data);
  if (!parsed.success) {
    throw new UsageError(`catálogo canônico inválido em "${path}":\n${formatZodError(parsed.error)}`);
  }
  return parsed.data;
}

interface CompareCommandOptions {
  json?: boolean;
  details?: boolean;
  fields?: ProductField[];
  disk?: boolean;
  failOnDiff?: boolean;
}

function parseFields(value: string): ProductField[] {
  const selected = new Set(value.split(',').map((field) => parseFieldOption(field.trim(), '--fields')));
  return PRODUCT_FIELDS.filter((field) => selected.has(field));
}

async function printComparison(ctx: CliContext, result: ComparisonView, json?: boolean): Promise<void> {
  const write = (text: string) => writeChunk(ctx.io.stdout, text);
  if (json) {
    await write('{\n');
    for (const section of ['added', 'removed', 'changed'] as const) {
      await write(`  "${section}": [`);
      let first = true;
      for (const entry of result[section]) {
        const data = JSON.stringify(entry, null, 2).replace(/\n/g, '\n    ');
        await write(`${first ? '\n' : ',\n'}    ${data}`);
        first = false;
      }
      await write(first ? '],\n' : '\n  ],\n');
    }
    await write(`  "unchanged": ${result.unchanged}\n}\n`);
    return;
  }

  const { added, removed, changed } = result.counts;
  await write(`${added} adicionados · ${removed} removidos · ${changed} alterados · ${result.unchanged} iguais\n`);
  for (const sku of result.added) await write(`+ ${JSON.stringify(sku)}\n`);
  for (const sku of result.removed) await write(`- ${JSON.stringify(sku)}\n`);
  for (const entry of result.changed) {
    await write(`~ ${JSON.stringify(entry.sku)} (${entry.fields.join(', ')})\n`);
    for (const change of entry.changes ?? []) {
      const beforeValue = change.before === null ? '(ausente)' : JSON.stringify(change.before);
      const afterValue = change.after === null ? '(ausente)' : JSON.stringify(change.after);
      await write(`  ${change.field}: ${beforeValue} → ${afterValue}\n`);
    }
  }
}

export function registerCompare(program: Command, ctx: CliContext, setExit: (code: number) => void): void {
  program.command('compare')
    .description('compara dois catálogos JSON ou NDJSON canônicos por SKU')
    .argument('<anterior>', 'catálogo de referência')
    .argument('<atual>', 'catálogo com as alterações')
    .option('--json', 'imprime a comparação em JSON')
    .option('--details', 'mostra os valores anterior e atual dos campos alterados')
    .option('--fields <campos>', 'compara apenas os campos indicados, separados por vírgula', parseFields)
    .option('--disk', 'usa um índice SQLite temporário para catálogos grandes')
    .option('--fail-on-diff', 'retorna exit 1 se houver diferenças')
    .action(async (before: string, after: string, options: CompareCommandOptions) => {
      const previous = readEntries(resolvePath(ctx, before));
      const current = readEntries(resolvePath(ctx, after));
      const print = async (result: ComparisonView) => {
        await printComparison(ctx, result, options.json);
        const { added, removed, changed } = result.counts;
        setExit(options.failOnDiff && added + removed + changed > 0 ? ExitCode.Validation : ExitCode.Ok);
      };
      if (options.disk) {
        await compareOnDisk(previous, current, options, print);
        return;
      }
      const result = await compareCatalogs(previous, current, options);
      await print({
        ...result,
        counts: { added: result.added.length, removed: result.removed.length, changed: result.changed.length },
      });
    });
}
