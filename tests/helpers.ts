import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli/main';
import type { Prompter } from '../src/cli/ui/prompts';

export const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));
export const fixture = (name: string) => join(FIXTURES, name);

class Capture extends Writable {
  chunks: string[] = [];
  isTTY: boolean;
  constructor(isTTY = false) {
    super();
    this.isTTY = isTTY;
  }
  override _write(chunk: Buffer, _enc: BufferEncoding, cb: () => void) {
    this.chunks.push(chunk.toString());
    cb();
  }
  get text() {
    return this.chunks.join('');
  }
}

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  prompter?: Prompter;
  tty?: boolean;
}

/** Executa a CLI em processo (conta para a cobertura). */
export async function run(args: string[], options: RunOptions = {}) {
  const stdout = new Capture(options.tty);
  const stderr = new Capture(options.tty);
  const stdin = Object.assign(new PassThrough(), { isTTY: false });
  const code = await main(['node', 'sheet-cat', ...args], {
    stdout,
    stderr,
    stdin,
    env: { NO_COLOR: '1', ...options.env },
    cwd: options.cwd ?? process.cwd(),
    prompter: options.prompter,
  });
  return { code, stdout: stdout.text, stderr: stderr.text };
}

export function tempDir(): { path: string; cleanup: () => void } {
  const path = mkdtempSync(join(tmpdir(), 'sheet-cat-test-'));
  return { path, cleanup: () => rmSync(path, { recursive: true, force: true }) };
}

/** Prompter de teste: responde a partir de filas pré-definidas. */
export function scriptedPrompter(answers: { select?: Array<string | undefined>; confirm?: Array<boolean | undefined> }): Prompter & { asked: string[] } {
  const selects = [...(answers.select ?? [])];
  const confirms = [...(answers.confirm ?? [])];
  const asked: string[] = [];
  return {
    asked,
    async select(message, _options, initial) {
      asked.push(message);
      return (selects.length ? selects.shift() : initial) as never;
    },
    async confirm(message, initial) {
      asked.push(message);
      return confirms.length ? confirms.shift() : initial;
    },
  };
}
