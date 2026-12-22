import { execa } from 'execa';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { fixture, tempDir } from '../helpers';

/** Testes contra o binário real (dist/ gerado no globalSetup), como o usuário roda via npx. */
const BIN = fileURLToPath(new URL('../../bin/sheet-cat.js', import.meta.url));
const tmp = tempDir();
afterAll(tmp.cleanup);

const cli = (args: string[], env: Record<string, string> = {}) =>
  execa('node', [BIN, ...args], { reject: false, env: { NO_COLOR: '1', ...env }, extendEnv: true });

describe('binário sheet-cat', () => {
  it('usa SQLite pelo executável distribuído quando --disk está ativo', async () => {
    const before = join(tmp.path, 'disk-bin-before.ndjson');
    const after = join(tmp.path, 'disk-bin-after.ndjson');
    writeFileSync(before, '{"sku":"A","price":10}\n');
    writeFileSync(after, '{"sku":"A","price":20}\n');
    const { exitCode, stdout } = await cli(['compare', before, after, '--disk', '--fields', 'price', '--json', '--fail-on-diff']);
    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout).changed).toEqual([{ sku: 'A', fields: ['price'] }]);
  });

  it('--help documenta tudo e sai com 0', async () => {
    const { exitCode, stdout } = await cli(['--help']);
    expect(exitCode).toBe(0);
    expect(stdout).toContain('Uso: sheet-cat');
    for (const cmd of ['convert', 'validate', 'compare', 'inspect', 'init-profile']) expect(stdout).toContain(cmd);
  });

  it('convert --help lista as opções principais', async () => {
    const { exitCode, stdout } = await cli(['convert', '--help']);
    expect(exitCode).toBe(0);
    for (const flag of ['--map', '--auto-map', '--out', '--report', '--group-by', '--dry-run', '--strict', '--sheet', '--format']) {
      expect(stdout).toContain(flag);
    }
  });

  it('--version imprime a versão do pacote e o identificador do build', async () => {
    const { stdout } = await cli(['--version']);
    const buildId = process.env.SHEET_CAT_BUILD_ID;
    const [version, build] = stdout.trim().split('+');
    expect(version).toBe(pkg.version);
    if (buildId) expect(build).toBe(`build.${buildId}`);
    else expect(build).toMatch(/^build\.local\.\d+$/);
  });

  it('inspect imprime as colunas', async () => {
    const { exitCode, stdout } = await cli(['inspect', fixture('clean.csv')]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain('Colunas (19)');
    expect(stdout).toMatch(/SKU Pai\s+parent_sku/);
  });

  it('--dry-run não grava arquivo', async () => {
    const out = join(tmp.path, 'dry.json');
    const { exitCode } = await cli(['convert', fixture('dirty.csv'), '--out', out, '--dry-run']);
    expect(exitCode).toBe(0);
    expect(existsSync(out)).toBe(false);
  });

  it('--strict retorna exit 1', async () => {
    const { exitCode, stderr } = await cli(['convert', fixture('dirty.csv'), '--out', join(tmp.path, 'strict.json'), '--strict']);
    expect(exitCode).toBe(1);
    expect(stderr).toContain('--strict');
  });

  it('validate retorna 1 com erros e 0 sem erros', async () => {
    expect((await cli(['validate', fixture('dirty.csv'), '-q'])).exitCode).toBe(1);
    expect((await cli(['validate', fixture('clean.csv'), '-q'])).exitCode).toBe(0);
  });

  it('erro de uso retorna 2', async () => {
    expect((await cli(['convert', 'nao-existe.csv'])).exitCode).toBe(2);
    expect((await cli(['convert', fixture('clean.csv'), '--opcao-invalida'])).exitCode).toBe(2);
  });

  it('saída limpa quando redirecionada; colorida com FORCE_COLOR', async () => {
    const plain = await cli(['convert', fixture('dirty.csv'), '--dry-run'], { NO_COLOR: '' });
    expect(plain.stderr).not.toContain('\u001B[');
    const colored = await cli(['convert', fixture('dirty.csv'), '--dry-run'], { FORCE_COLOR: '1', NO_COLOR: '' });
    expect(colored.stderr).toContain('\u001B[');
  });

  it('stdout pode ser encadeado em outro programa', async () => {
    const { stdout } = await cli(['convert', fixture('clean.csv'), '-m', 'vtex', '-q']);
    const catalog = JSON.parse(stdout);
    expect(catalog[0].Skus).toHaveLength(2);
  });

  it('encerra em silêncio quando o leitor fecha o pipe antes do fim', async () => {
    const input = join(tmp.path, 'pipe.csv');
    writeFileSync(input, 'SKU,Nome,Preço\n' + Array.from({ length: 5000 }, (_, i) => `S${i},Produto,1\n`).join(''));
    const child = spawn(process.execPath, [BIN, 'convert', input, '-f', 'csv', '-q']);
    const completion = once(child, 'close');
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    const [firstChunk] = await once(child.stdout, 'data');
    child.stdout.destroy();
    expect(firstChunk.toString()).toMatch(/^sku,parent_sku,/);
    expect(await completion).toEqual([0, null]);
    expect(stderr).toBe('');
  });

  it('convert grava arquivos em disco', async () => {
    const out = join(tmp.path, 'catalogo.json');
    const report = join(tmp.path, 'erros.csv');
    const { exitCode } = await cli(['convert', fixture('dirty.csv'), '--map', 'vtex', '--out', out, '--report', report]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(readFileSync(out, 'utf8'))).toHaveLength(2);
    expect(readFileSync(report, 'utf8')).toContain('duplicate_sku');
  });
});
