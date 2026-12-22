/**
 * Benchmark de memória: gera uma planilha com N linhas (padrão 100 mil),
 * converte com o binário da CLI por streaming e falha se o pico de memória
 * (RSS do processo, medido pelo SO) passar do limite. Requer `npm run build`.
 *
 *   npm run bench                       # 100k linhas CSV, limite 300 MB
 *   npm run bench -- --rows 200000 --limit 300 --format xlsx
 */
import ExcelJS from 'exceljs';
import { createHash } from 'node:crypto';
import { createWriteStream, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { execa } from 'execa';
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
    'shared-strings': { type: 'boolean', default: false },
    repeat: { type: 'string', default: '1' },
    'heap-limit': { type: 'string' },
  },
});
const ROWS = Number(values.rows);
const LIMIT_MB = Number(values.limit);
const repeats = Number(values.repeat);
const heapLimit = values['heap-limit'] === undefined ? undefined : Number(values['heap-limit']);
if (!Number.isSafeInteger(ROWS) || ROWS < 1 || !Number.isFinite(LIMIT_MB) || LIMIT_MB <= 0
  || !Number.isSafeInteger(repeats) || repeats < 1) throw new Error('use --rows e --repeat inteiros positivos e --limit positivo');
if (!['csv', 'xlsx'].includes(values.format) || (values['shared-strings'] && values.format !== 'xlsx')) {
  throw new Error('use --format csv ou xlsx; --shared-strings exige --format xlsx');
}
if (heapLimit !== undefined && (!Number.isSafeInteger(heapLimit) || heapLimit < 1)) {
  throw new Error('use --heap-limit com um inteiro positivo em MiB');
}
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
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: path, useSharedStrings: values['shared-strings'] });
  const sheet = workbook.addWorksheet('Produtos');
  sheet.addRow(HEADERS).commit();
  for (let i = 0; i < ROWS; i++) sheet.addRow(row(i)).commit();
  sheet.commit();
  await workbook.commit();
}

try {
  const input = join(dir, `large.${values.format}`);
  console.log(`gerando ${ROWS.toLocaleString('pt-BR')} linhas (${values.format})...`);
  await (values.format === 'xlsx' ? generateXlsx(input) : generateCsv(input));
  console.log(`arquivo: ${(statSync(input).size / 1024 / 1024).toFixed(1)} MiB`);

  const output = join(dir, 'large.json');
  const args = [BIN, 'convert', input, '--out', output, '--report', join(dir, 'large-erros.csv'), '--force', '--quiet'];
  if (values.group) args.push('--group-by');
  let digest: string | undefined;
  const nodeOptions = heapLimit === undefined ? [] : [`--max-old-space-size=${heapLimit}`];
  for (let attempt = 1; attempt <= repeats; attempt++) {
    const started = performance.now();
    const child = await execa(process.execPath, [...nodeOptions, '--import', pathToFileURL(PROBE).href, ...args], { reject: false, env: { NO_COLOR: '1' } });
    const seconds = (performance.now() - started) / 1000;
    const match = child.stderr.match(/__MEMORY__ (.+)/);
    if (!match || child.exitCode !== 0) throw new Error(`a conversão falhou (exit ${child.exitCode}): ${child.stderr}`);
    const { peakRss, peakHeap } = JSON.parse(match[1]!) as { peakRss: number; peakHeap: number };
    const contents = readFileSync(output);
    const outputDigest = createHash('sha256').update(contents).digest('hex');
    if (digest && outputDigest !== digest) throw new Error('o catálogo mudou entre tentativas');
    digest = outputDigest;
    const written = (JSON.parse(contents.toString('utf8')) as unknown[]).length;
    const rss = peakRss / 1024 / 1024;
    console.log(`${attempt}/${repeats} · ${written} entradas · ${seconds.toFixed(2)}s · RSS ${rss.toFixed(1)} MiB · heap ${(peakHeap / 1024 / 1024).toFixed(1)} MiB`);
    if (rss > LIMIT_MB) {
      console.error(`✖ pico de memória acima de ${LIMIT_MB} MiB`);
      process.exitCode = 1;
    }
  }
  console.log(`SHA-256 do catálogo: ${digest}`);
} finally {
  if (!process.env.KEEP_BENCH_FILES) rmSync(dir, { recursive: true, force: true });
}
