import type { Readable, Writable } from 'node:stream';
import { createColors, shouldUseColor, type Colors } from './ui/colors';
import { createClackPrompter, type Prompter } from './ui/prompts';

type Tty = { isTTY?: boolean };

export interface CliIO {
  stdout: Writable & Tty;
  stderr: Writable & Tty;
  stdin: Readable & Tty;
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** Substitui os prompts do terminal (testes). */
  prompter?: Prompter;
}

export interface CliContext {
  io: CliIO;
  /** Cores para mensagens no stderr. */
  colors: Colors;
  /** Cores para o stdout (tabelas do inspect). */
  outColors: Colors;
  interactive: boolean;
  prompter: Prompter;
  /** Escreve uma linha no stderr (mensagens para humanos). */
  log(message?: string): void;
  /** Escreve uma linha no stdout (dados). */
  out(message?: string): void;
}

export const ExitCode = { Ok: 0, Validation: 1, Usage: 2 } as const;

export function createContext(io: CliIO): CliContext {
  const interactive = Boolean(io.prompter) || (Boolean(io.stdin.isTTY) && Boolean(io.stderr.isTTY) && io.env.CI === undefined);
  return {
    io,
    colors: createColors(shouldUseColor(io.stderr, io.env)),
    outColors: createColors(shouldUseColor(io.stdout, io.env)),
    interactive,
    prompter: io.prompter ?? createClackPrompter(io.stdin, io.stderr),
    log: (message = '') => void io.stderr.write(`${message}\n`),
    out: (message = '') => void io.stdout.write(`${message}\n`),
  };
}
