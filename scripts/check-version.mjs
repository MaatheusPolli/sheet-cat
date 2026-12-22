import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const base = process.argv[2];

function components(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Versão inválida: ${version}. Use MAJOR.MINOR.PATCH.`);
  }
  return version.split('.').map(BigInt);
}

try {
  const current = components(pkg.version);
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) {
    throw new Error('package.json e package-lock.json devem ter a mesma versão.');
  }
  if (base) {
    const previousVersion = JSON.parse(execFileSync('git', ['show', `${base}:package.json`], { encoding: 'utf8' })).version;
    const previous = components(previousVersion);
    const firstChange = current.findIndex((part, index) => part !== previous[index]);
    if (firstChange === -1 || current[firstChange] < previous[firstChange]) {
      throw new Error(`A versão ${pkg.version} deve ser maior que ${previousVersion}. Execute npm run version:patch, version:minor ou version:major.`);
    }
  }
  console.log(`Versão validada: ${pkg.version}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
