import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const destination = resolve(process.argv[2] ?? root);
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Execute npm run pack:release após gerar o build.');

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const staging = mkdtempSync(join(tmpdir(), 'sheet-cat-package-'));
try {
  for (const file of ['package.json', 'package-lock.json', ...pkg.files]) {
    cpSync(join(root, file), join(staging, file), { recursive: true });
  }
  const runNpm = (...args) => execFileSync(process.execPath, [npm, ...args], { cwd: staging, stdio: 'inherit' });
  runNpm('ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund');

  // Os consumidores não aplicam os overrides do SheetCat. Registra as versões
  // já instaladas nos manifestos empacotados para que o npm reconheça a árvore.
  const bundledOverrides = { 'archiver-utils': ['glob'], exceljs: ['unzipper', 'uuid'] };
  const lock = JSON.parse(readFileSync(join(staging, 'package-lock.json'), 'utf8'));
  for (const location of Object.keys(lock.packages).filter(Boolean)) {
    const name = location.split('node_modules/').at(-1);
    const overrides = Object.hasOwn(bundledOverrides, name) ? bundledOverrides[name] : [];
    const manifest = join(staging, location, 'package.json');
    if (!overrides.length || !existsSync(manifest)) continue;
    const resolveDependency = createRequire(manifest);
    const dependency = JSON.parse(readFileSync(manifest, 'utf8'));
    for (const overridden of overrides) {
      if (dependency.dependencies?.[overridden]) {
        const resolved = resolveDependency(`${overridden}/package.json`);
        dependency.dependencies[overridden] = resolved.version;
      }
    }
    writeFileSync(manifest, JSON.stringify(dependency, null, 2) + '\n');
  }

  // Empacota a árvore XLSX já resolvida pelo lockfile e pelos overrides da raiz.
  pkg.bundledDependencies = ['exceljs'];
  writeFileSync(join(staging, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  mkdirSync(destination, { recursive: true });
  runNpm('pack', '--ignore-scripts', '--silent', '--pack-destination', destination);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
