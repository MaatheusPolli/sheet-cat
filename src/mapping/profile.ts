import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { z } from 'zod';
import { PRODUCT_FIELDS, type ProductField } from '../domain/product';
import { UsageError } from '../errors';
import { compactKey } from './similarity';

export const OUTPUT_FORMATS = ['json', 'ndjson', 'csv', 'vtex', 'tray'] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

const fieldEnum = z.enum(PRODUCT_FIELDS as [ProductField, ...ProductField[]]);
const aliasList = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).transform((v) => (Array.isArray(v) ? v : [v]));
const defaultValue = z.union([z.string(), z.number(), z.boolean()]);

export const ProfileSchema = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    extends: z.string().optional(),
    output: z.enum(OUTPUT_FORMATS).optional(),
    columns: z.partialRecord(fieldEnum, aliasList).optional(),
    required: z.array(fieldEnum).optional(),
    defaults: z.partialRecord(fieldEnum, defaultValue).optional(),
    units: z
      .object({
        weight: z.enum(['g', 'kg', 'mg', 'lb', 'oz']).optional(),
        length: z.enum(['mm', 'cm', 'm', 'in']).optional(),
      })
      .strict()
      .optional(),
    group_by: fieldEnum.optional(),
  })
  .strict();

export type ProfileInput = z.input<typeof ProfileSchema>;

export interface Profile {
  name: string;
  description?: string;
  output: OutputFormat;
  /** Apelidos aceitos por campo, na ordem de preferência. */
  columns: Partial<Record<ProductField, string[]>>;
  required: ProductField[];
  defaults: Partial<Record<ProductField, string | number | boolean>>;
  units: { weight: 'g' | 'kg' | 'mg' | 'lb' | 'oz'; length: 'mm' | 'cm' | 'm' | 'in' };
  group_by?: ProductField;
}

export const BUILTIN_PROFILES = ['generic', 'vtex', 'tray'] as const;

function findPackageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(dir, 'profiles', 'generic.yml')) && existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('diretório de perfis embutidos não encontrado');
    dir = parent;
  }
}

export function builtinProfilePath(name: string): string {
  return join(findPackageRoot(), 'profiles', `${name}.yml`);
}

function isBuiltin(ref: string): boolean {
  return (BUILTIN_PROFILES as readonly string[]).includes(ref);
}

export function formatZodError(error: z.ZodError): string {
  return error.issues.map((i) => `  - ${i.path.join('.') || '(raiz)'}: ${i.message}`).join('\n');
}

/** Apelidos do filho têm prioridade; os do pai continuam aceitos depois deles. */
function mergeColumns(
  parent: Partial<Record<ProductField, string[]>> = {},
  child: Partial<Record<ProductField, string[]>> = {},
): Partial<Record<ProductField, string[]>> {
  const merged: Partial<Record<ProductField, string[]>> = {};
  for (const field of PRODUCT_FIELDS) {
    const aliases = [...(child[field] ?? []), ...(parent[field] ?? [])];
    if (aliases.length) merged[field] = [...new Set(aliases)];
  }
  return merged;
}

/** Valida e resolve um perfil já carregado (sem I/O, exceto `extends`). */
export function parseProfile(data: unknown, source = 'perfil', parent?: Profile): Profile {
  const parsed = ProfileSchema.safeParse(data);
  if (!parsed.success) {
    throw new UsageError(`perfil inválido (${source}):\n${formatZodError(parsed.error)}`);
  }
  const p = parsed.data;
  return {
    name: p.name,
    description: p.description ?? parent?.description,
    output: p.output ?? parent?.output ?? 'json',
    columns: mergeColumns(parent?.columns, p.columns),
    required: p.required ?? parent?.required ?? ['sku'],
    defaults: { ...parent?.defaults, ...p.defaults },
    units: {
      weight: p.units?.weight ?? parent?.units.weight ?? 'kg',
      length: p.units?.length ?? parent?.units.length ?? 'cm',
    },
    group_by: p.group_by ?? parent?.group_by,
  };
}

/**
 * Carrega um perfil por nome embutido (generic, vtex, tray) ou caminho YAML.
 * Suporta `extends: <nome|caminho>` para herdar colunas e padrões.
 */
export async function loadProfile(ref: string, seen: string[] = []): Promise<Profile> {
  const path = isBuiltin(ref) ? builtinProfilePath(ref) : resolve(ref);
  if (seen.includes(path)) throw new UsageError(`perfil com herança circular: ${[...seen, path].join(' → ')}`);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new UsageError(`perfil não encontrado: ${ref} (use ${BUILTIN_PROFILES.join(', ')} ou um caminho .yml)`);
  }
  let data: unknown;
  try {
    data = YAML.parse(text);
  } catch (error) {
    throw new UsageError(`perfil ${ref} não é um YAML válido: ${(error as Error).message}`);
  }
  const extendsRef = (data as { extends?: unknown } | null)?.extends;
  let parent: Profile | undefined;
  if (typeof extendsRef === 'string') {
    const parentRef = isBuiltin(extendsRef) ? extendsRef : resolve(dirname(path), extendsRef);
    parent = await loadProfile(parentRef, [...seen, path]);
  }
  return parseProfile(data, ref, parent);
}

export function profileToYaml(profile: ProfileInput): string {
  return YAML.stringify(profile, { lineWidth: 0 });
}

export interface MappingResolution {
  /** campo → cabeçalho da planilha */
  mapping: Partial<Record<ProductField, string>>;
  unmappedHeaders: string[];
  missingRequired: ProductField[];
}

/** Casa os cabeçalhos da planilha com os apelidos do perfil (sem acento/caixa/pontuação). */
export function resolveMapping(headers: string[], profile: Pick<Profile, 'columns' | 'required' | 'defaults'>): MappingResolution {
  const byKey = new Map<string, string>();
  for (const h of headers) {
    const key = compactKey(h);
    if (key && !byKey.has(key)) byKey.set(key, h);
  }
  const used = new Set<string>();
  const mapping: Partial<Record<ProductField, string>> = {};
  for (const field of PRODUCT_FIELDS) {
    const aliases = [...(profile.columns[field] ?? []), field];
    for (const alias of aliases) {
      const header = byKey.get(compactKey(alias));
      if (header && !used.has(header)) {
        mapping[field] = header;
        used.add(header);
        break;
      }
    }
  }
  return {
    mapping,
    unmappedHeaders: headers.filter((h) => !used.has(h)),
    missingRequired: profile.required.filter((f) => !mapping[f] && profile.defaults[f] === undefined),
  };
}
