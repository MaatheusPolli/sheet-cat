import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { fixture, run, tempDir } from '../helpers';

const tmp = tempDir();
afterAll(tmp.cleanup);
const out = (name: string) => join(tmp.path, name);
const read = (name: string) => readFileSync(out(name), 'utf8');

describe('convert: planilha suja → catálogo + relatório (snapshot)', () => {
  it('perfil genérico, JSON agrupado e relatório CSV', async () => {
    const result = await run(['convert', fixture('dirty.csv'), '--out', out('dirty.json'), '--report', out('dirty-erros.csv'), '--group-by', '-q']);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(read('dirty.json'))).toMatchSnapshot('catalogo');
    expect(read('dirty-erros.csv')).toMatchSnapshot('relatorio');
  });

  it('perfil VTEX', async () => {
    const result = await run(['convert', fixture('dirty.csv'), '--map', 'vtex', '--out', out('vtex.json'), '-q']);
    expect(result.code).toBe(0);
    expect(JSON.parse(read('vtex.json'))).toMatchSnapshot();
  });

  it('perfil Tray com relatório JSON', async () => {
    const result = await run(['convert', fixture('dirty.csv'), '--map', 'tray', '--out', out('tray.json'), '--report', out('tray-erros.json'), '-q']);
    expect(result.code).toBe(0);
    expect(JSON.parse(read('tray.json'))).toMatchSnapshot('catalogo');
    expect(JSON.parse(read('tray-erros.json'))).toMatchSnapshot('relatorio');
  });

  it('planilha limpa → CSV (formato inferido pela extensão)', async () => {
    const result = await run(['convert', fixture('clean.csv'), '--out', out('clean.csv'), '-q']);
    expect(result.code).toBe(0);
    expect(read('clean.csv')).toMatchSnapshot();
  });

  it('XLSX → JSON no stdout', async () => {
    const result = await run(['convert', fixture('products.xlsx'), '--sheet', 'Produtos', '-q']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchSnapshot();
  });
});
