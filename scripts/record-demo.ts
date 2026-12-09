/**
 * Grava docs/demo.cast (asciicast v2) executando a CLI de verdade.
 *   npm run build && npx tsx scripts/record-demo.ts
 * Para o GIF do README: agg --font-size 16 --theme monokai --idle-time-limit 3 docs/demo.cast docs/demo.gif
 */
import { execaSync } from 'execa';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'sheet-cat-demo-'));
execaSync('cp', [join(root, 'tests/fixtures/dirty.csv'), join(work, 'produtos.csv')]);

const width = 132;
const height = 32;
const events: Array<[number, 'o', string]> = [];
let t = 0.3;
const out = (text: string, delay = 0) => {
  t += delay;
  events.push([Number(t.toFixed(3)), 'o', text.replace(/\n/g, '\r\n')]);
};
const type = (command: string) => {
  out('\u001B[32m$\u001B[0m ');
  for (const ch of command) out(ch, 0.035 + Math.random() * 0.03);
  out('\n', 0.25);
};
const run = (args: string[], pause = 2.5) => {
  type(`sheet-cat ${args.join(' ')}`);
  const result = execaSync('node', [join(root, 'bin/sheet-cat.js'), ...args], {
    cwd: work,
    reject: false,
    env: { FORCE_COLOR: '1', COLUMNS: String(width) },
  });
  const text = [result.stdout, result.stderr].filter(Boolean).join('\n');
  out(text + '\n', 0.4);
  out('', pause);
};

run(['inspect', 'produtos.csv', '-n', '0'], 3);
out('\u001B[2J\u001B[H', 0.2);
run(['convert', 'produtos.csv', '--map', 'vtex', '--out', 'catalogo.json', '--report', 'erros.csv'], 4);
out('\u001B[2J\u001B[H', 0.2);
type('head -c 400 catalogo.json');
out(execaSync('head', ['-c', '400', join(work, 'catalogo.json')]).stdout + '\n…\n', 0.3);
out('', 3);

const header = { version: 2, width, height, timestamp: Math.floor(Date.now() / 1000), title: 'sheet-cat', env: { TERM: 'xterm-256color', SHELL: '/bin/bash' } };
writeFileSync(join(root, 'docs/demo.cast'), [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join('\n') + '\n');
rmSync(work, { recursive: true, force: true });
console.log('docs/demo.cast gravado');
