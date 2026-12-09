import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { UsageError } from '../../src/errors';
import { loadProfile, parseProfile, profileToYaml, resolveMapping } from '../../src/mapping/profile';
import { tempDir } from '../helpers';

const tmp = tempDir();
afterAll(tmp.cleanup);
const write = (name: string, content: string) => {
  const path = join(tmp.path, name);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  return path;
};

describe('perfis embutidos', () => {
  it.each(['generic', 'vtex', 'tray'])('%s é válido', async (name) => {
    const profile = await loadProfile(name);
    expect(profile.name).toBe(name);
    expect(profile.required).toContain('sku');
    expect(profile.columns.sku?.length).toBeGreaterThan(0);
  });

  it('vtex herda os apelidos do genérico com prioridade para os próprios', async () => {
    const vtex = await loadProfile('vtex');
    expect(vtex.output).toBe('vtex');
    expect(vtex.group_by).toBe('parent_sku');
    expect(vtex.columns.sku?.[0]).toBe('_IDSKU');
    expect(vtex.columns.sku).toContain('Referência');
    expect(vtex.defaults.active).toBe(true);
    expect(vtex.units).toEqual({ weight: 'kg', length: 'cm' });
  });
});

describe('loadProfile', () => {
  it('carrega um YAML com extends relativo', async () => {
    write('base/pai.yml', 'name: pai\nextends: generic\nunits: { weight: g }\ncolumns:\n  sku: Código Interno\n');
    const path = write('base/filho.yml', 'name: filho\nextends: ./pai.yml\noutput: csv\nrequired: [sku]\n');
    const profile = await loadProfile(path);
    expect(profile).toMatchObject({ name: 'filho', output: 'csv', required: ['sku'], units: { weight: 'g', length: 'cm' } });
    expect(profile.columns.sku?.[0]).toBe('Código Interno');
  });

  it('erros de schema são legíveis', async () => {
    const path = write('ruim.yml', 'name: ruim\ncolumns:\n  preco: [Preço]\noutput: xml\n');
    await expect(loadProfile(path)).rejects.toThrow(UsageError);
    await expect(loadProfile(path)).rejects.toThrow(/perfil inválido .*\n.*columns\.preco|output/s);
  });

  it('arquivo inexistente', async () => {
    await expect(loadProfile(join(tmp.path, 'nao-existe.yml'))).rejects.toThrow(/perfil não encontrado/);
  });

  it('YAML inválido', async () => {
    const path = write('quebrado.yml', 'name: [unclosed\n');
    await expect(loadProfile(path)).rejects.toThrow(/não é um YAML válido/);
  });

  it('herança circular', async () => {
    write('a.yml', 'name: a\nextends: ./b.yml\n');
    const b = write('b.yml', 'name: b\nextends: ./a.yml\n');
    await expect(loadProfile(b)).rejects.toThrow(/herança circular/);
  });

  it('parseProfile aplica padrões', () => {
    expect(parseProfile({ name: 'x' })).toEqual({
      name: 'x',
      description: undefined,
      output: 'json',
      columns: {},
      required: ['sku'],
      defaults: {},
      units: { weight: 'kg', length: 'cm' },
      group_by: undefined,
    });
  });

  it('profileToYaml gera YAML legível', () => {
    expect(profileToYaml({ name: 'x', columns: { sku: ['A'] } })).toBe('name: x\ncolumns:\n  sku:\n    - A\n');
  });
});

describe('resolveMapping', () => {
  it('casa cabeçalhos ignorando acento, caixa e pontuação', async () => {
    const generic = await loadProfile('generic');
    const result = resolveMapping(['COD. PRODUTO', 'nome do produto', 'Preco', 'Coluna Estranha'], generic);
    expect(result.mapping).toEqual({ sku: 'COD. PRODUTO', name: 'nome do produto', price: 'Preco' });
    expect(result.unmappedHeaders).toEqual(['Coluna Estranha']);
    expect(result.missingRequired).toEqual([]);
  });

  it('respeita a ordem de preferência dos apelidos e usa cada coluna uma vez', () => {
    const result = resolveMapping(['Código', 'SKU'], { columns: { sku: ['SKU', 'Código'], parent_sku: ['Código'] }, required: ['sku', 'name'], defaults: {} });
    expect(result.mapping).toEqual({ sku: 'SKU', parent_sku: 'Código' });
    expect(result.missingRequired).toEqual(['name']);
  });

  it('campo com valor padrão não é considerado ausente', () => {
    const result = resolveMapping(['sku'], { columns: {}, required: ['sku', 'active'], defaults: { active: true } });
    expect(result.missingRequired).toEqual([]);
  });
});
