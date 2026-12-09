/**
 * Benchmark de memória: gera uma planilha com N linhas (padrão 100 mil),
 * converte com o binário da CLI por streaming e falha se o pico de memória
 * (RSS do processo, medido pelo SO) passar do limite. Requer `npm run build`.
 *
 *   npm run bench                       # 100k linhas CSV, limite 300 MB
 *   npm run bench -- --rows 200000 --limit 300 --format xlsx
 */
import ExcelJS from 'exceljs';
import { createWriteStream, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { execa } from 'execa';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ean13CheckDigit } from '../src/validate/rules/ean.ts';

// Mede o binário real (dist/), do jeito que o usuário roda via npx.
const BIN = fileURLToPath(new URL('../bin/sheet-cat.js', import.meta.url));
const PROBE = fileURLToPath(new URL('./memory-probe.mjs', import.meta.url));

const { values } = parseArgs({
  options: {
    rows: { type: 'string', default: '100000' },
    limit: { type: 'string', default: '300' },
    format: { type: 'string', default: 'csv' },
    group: { type: 'boolean', default: false },
  },
});
const ROWS = Number(values.rows);
const LIMIT_MB = Number(values.limit);
const dir = mkdtempSync(join(tmpdir(), 'sheet-cat-bench-'));

const HEADERS = ['SKU', 'SKU Pai', 'Nome', 'Descrição', 'Marca', 'Categoria', 'Preço', 'Preço de Lista', 'Estoque', 'EAN', 'NCM', 'Peso', 'Altura', 'Largura', 'Comprimento', 'Ativo', 'Cor', 'Tamanho'];

function row(i: number): string[] {
  const base = String(789100000000 + i).slice(0, 12);
  const ean = i % 50 === 0 ? '789100' : base + ean13CheckDigit(base);
  const sku = i % 997 === 0 && i > 0 ? `SKU-${i - 1}` : `SKU-${i}`; // alguns duplicados
  return [sku, `PAI-${Math.floor(i / 4)}`, `Produto de teste número ${i}`, `Descrição longa do produto ${i} com acentuação: ação, coração, pão.`, `Marca ${i % 40}`, `Categoria ${i % 25} > Sub ${i % 7}`, `${(i % 1000) + 1},${String(i % 100).padStart(2, '0')}`, `${(i % 1000) + 50},00`, String(i % 300), ean, '61091000', `${(i % 5) + 1}00g`, '10', '20', '30', i % 2 ? 'sim' : 'não', ['Azul', 'Preto', 'Branco'][i % 3]!, ['P', 'M', 'G', 'GG'][i % 4]!];
}

async function generateCsv(path: string): Promise<void> {
  const out = createWriteStream(path);
  out.write(HEADERS.join(';') + '\n');
  for (let i = 0; i < ROWS; i++) {
    if (!out.write(row(i).join(';') + '\n')) await once(out, 'drain');
  }
  out.end();
  await once(out, 'finish');
}

async function generateXlsx(path: string): Promise<void> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: path, useSharedStrings: false });
  const sheet = workbook.addWorksheet('Produtos');
  sheet.addRow(HEADERS).commit();
  for (let i = 0; i < ROWS; i++) sheet.addRow(row(i)).commit();
  sheet.commit();
  await workbook.commit();
}

const input = join(dir, `large.${values.format}`);
console.log(`gerando ${ROWS.toLocaleString('pt-BR')} linhas (${values.format})...`);
await (values.format === 'xlsx' ? generateXlsx(input) : generateCsv(input));
console.log(`arquivo: ${(statSync(input).size / 1024 / 1024).toFixed(1)} MB`);

const output = join(dir, 'large.json');
const args = [BIN, 'convert', input, '--out', output, '--report', join(dir, 'large-erros.csv'), '--force', '--quiet'];
if (values.group) args.push('--group-by');
const started = performance.now();
const child = await execa('node', ['--import', pathToFileURL(PROBE).href, ...args],{ reject: false, env: { NO_COLOR: '1' } });
const seconds = (performance.now() - started) / 1000;
const match = child.stderr.match(/__MEMORY__ (.+)/);
if (!match || child.exitCode !== 0) {
  console.error(child.stderr);
  throw new Error(`a conversão falhou (exit ${child.exitCode})`);
}
const { peakRss, peakHeap } = JSON.parse(match[1]!) as { peakRss: number; peakHeap: number };
const summary = { rows: ROWS, written: (JSON.parse(readFileSync(output, 'utf8')) as unknown[]).length };
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

console.log(`linhas: ${ROWS} · entradas no catálogo: ${summary.written}`);
console.log(`tempo: ${seconds.toFixed(2)}s (${Math.round(summary.rows / seconds).toLocaleString('pt-BR')} linhas/s)`);
console.log(`pico RSS: ${mb(peakRss)} MB · pico heap: ${mb(peakHeap)} MB · limite: ${LIMIT_MB} MB`);
if (!process.env.KEEP_BENCH_FILES) rmSync(dir, { recursive: true, force: true });

if (peakRss / 1024 / 1024 > LIMIT_MB) {
  console.error(`✖ pico de memória acima do limite (${mb(peakRss)} MB > ${LIMIT_MB} MB)`);
  process.exit(1);
}
console.log('✔ dentro do limite de memória');
