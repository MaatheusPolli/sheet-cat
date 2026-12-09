import * as clack from '@clack/prompts';
import type { Readable, Writable } from 'node:stream';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/** Abstração das perguntas interativas (injetável nos testes). */
export interface Prompter {
  /** Retorna undefined se o usuário cancelar (Ctrl+C / Esc). */
  select<T extends string>(message: string, options: SelectOption<T>[], initial?: T): Promise<T | undefined>;
  confirm(message: string, initial?: boolean): Promise<boolean | undefined>;
}

export function createClackPrompter(input: Readable, output: Writable): Prompter {
  return {
    async select(message, options, initial) {
      const answer = await clack.select({ message, options: options as never, initialValue: initial, input, output });
      return clack.isCancel(answer) ? undefined : (answer as never);
    },
    async confirm(message, initial = true) {
      const answer = await clack.confirm({ message, initialValue: initial, input, output });
      return clack.isCancel(answer) ? undefined : answer;
    },
  };
}
