import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { tempDir } from '../helpers';

const tmp = tempDir();
afterAll(tmp.cleanup);
const scripts = join(tmp.path, 'scripts');
mkdirSync(scripts);
const check = join(scripts, 'check-version.mjs');
copyFileSync(fileURLToPath(new URL('../../scripts/check-version.mjs', import.meta.url)), check);

function runCheck(version: string, options: { base?: string; rootVersion?: string; lockVersion?: string } = {}) {
  writeFileSync(join(tmp.path, 'package.json'), JSON.stringify({ version }));
  writeFileSync(join(tmp.path, 'package-lock.json'), JSON.stringify({
    version: options.lockVersion ?? version,
    packages: { '': { version: options.rootVersion ?? version } },
  }));
  return spawnSync(process.execPath, [check, ...(options.base ? [options.base] : [])], { encoding: 'utf8' });
}

describe('verificação de versão', () => {
  it('aceita uma versão estável sincronizada', () => {
    const result = runCheck('1.2.3');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Versão validada: 1.2.3');
  });

  it.each([
    { lockVersion: '1.2.2' },
    { rootVersion: '1.2.2' },
  ])('rejeita um lockfile divergente (%j)', (options) => {
    const result = runCheck('1.2.3', options);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('devem ter a mesma versão');
  });

  it('rejeita formato fora da versão estável esperada pela CI', () => {
    const result = runCheck('1.2.03');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Use MAJOR.MINOR.PATCH');
  });

  it('compara com a versão-base numericamente e rejeita a mesma versão ou uma anterior', () => {
    const { version } = JSON.parse(execFileSync('git', ['show', 'HEAD:package.json'], { encoding: 'utf8' })) as { version: string };
    const [major, minor, patch] = version.split('.').map(Number);
    const previous = major! > 0 ? `${major! - 1}.999.999` : minor! > 0 ? `0.${minor! - 1}.999` : `0.0.${Math.max(patch! - 1, 0)}`;
    const next = `${major}.${minor}.${patch! + 10}`;
    expect(runCheck(version, { base: 'HEAD' }).stderr).toContain('deve ser maior');
    if (previous !== version) expect(runCheck(previous, { base: 'HEAD' }).stderr).toContain('deve ser maior');
    expect(runCheck(next, { base: 'HEAD' }).status).toBe(0);
  });
});
