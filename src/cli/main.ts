import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command, CommanderError, Help } from 'commander';
import pkg from '../../package.json';
import { UsageError } from '../errors';
import { registerCompare } from './commands/compare';
import { registerConvert } from './commands/convert';
import { registerInitProfile } from './commands/init-profile';
import { registerInspect } from './commands/inspect';
import { registerValidate } from './commands/validate';
import { createContext, ExitCode, type CliIO } from './context';

declare const __SHEET_CAT_BUILD_ID__: string;
const version = typeof __SHEET_CAT_BUILD_ID__ === 'undefined'
  ? pkg.version
  : `${pkg.version}+build.${__SHEET_CAT_BUILD_ID__}`;

const EXAMPLES = `
Exemplos:
  $ sheet-cat inspect produtos.xlsx
  $ sheet-cat convert produtos.xlsx --map vtex --out catalogo.json --report erros.csv
  $ sheet-cat convert produtos.csv --auto-map --dry-run
  $ sheet-cat validate produtos.csv --map perfil.yml --strict
  $ sheet-cat compare anterior.json atual.json --json
  $ sheet-cat init-profile meu-perfil.yml --from produtos.xlsx

Exit codes: 0 sucesso · 1 erro de validação · 2 erro de uso`;

const HELP_LABELS: Array<[RegExp, string]> = [
  [/^Usage:/gm, 'Uso:'],
  [/^Options:/gm, 'Opções:'],
  [/^Commands:/gm, 'Comandos:'],
  [/^Arguments:/gm, 'Argumentos:'],
  [/\(default: /g, '(padrão: '],
  [/\[options\]/g, '[opções]'],
  [/\[command\]/g, '[comando]'],
];

const ERROR_MESSAGES: Array<[RegExp, string]> = [
  [/^error: unknown option/, 'erro: opção desconhecida'],
  [/^error: unknown command/, 'erro: comando desconhecido'],
  [/^error: missing required argument/, 'erro: argumento obrigatório ausente'],
  [/^error: option '(.+)' argument missing/, "erro: a opção '$1' precisa de um valor"],
  [/^error: too many arguments.*/, 'erro: argumentos demais'],
  [/\(Did you mean (.+)\?\)/, '(você quis dizer $1?)'],
  [/^error:/, 'erro:'],
];

const translateError = (message: string) => ERROR_MESSAGES.reduce((text, [pattern, label]) => text.replace(pattern, label), message);

/** Ajuda do commander em português. */
function formatHelp(command: Command, helper: Help): string {
  return HELP_LABELS.reduce((text, [pattern, label]) => text.replace(pattern, label), Help.prototype.formatHelp.call(helper, command, helper));
}

export function defaultIO(): CliIO {
  return { stdout: process.stdout, stderr: process.stderr, stdin: process.stdin, env: process.env, cwd: process.cwd() };
}

/** Executa a CLI e devolve o exit code (não chama process.exit). */
export async function main(argv: string[] = process.argv, io: CliIO = defaultIO()): Promise<number> {
  const ctx = createContext(io);
  let exitCode: number = ExitCode.Ok;
  const setExit = (code: number) => {
    exitCode = code;
  };

  const program = new Command()
    .name('sheet-cat')
    .description('Converte planilhas de produtos (CSV/XLSX) em catálogo pronto para e-commerce.')
    .version(version, '-v, --version', 'mostra a versão e o identificador do build')
    .helpOption('-h, --help', 'mostra a ajuda')
    .helpCommand('help [comando]', 'mostra a ajuda de um comando')
    .exitOverride()
    .configureHelp({ formatHelp })
    .configureOutput({
      writeOut: (s) => void io.stdout.write(s),
      writeErr: (s) => void io.stderr.write(s),
      outputError: (s, write) => write(ctx.colors.red(translateError(s))),
    })
    .showHelpAfterError('(use --help para ver as opções)')
    .addHelpText('after', EXAMPLES);

  registerConvert(program, ctx, setExit);
  registerCompare(program, ctx, setExit);
  registerValidate(program, ctx, setExit);
  registerInspect(program, ctx, setExit);
  registerInitProfile(program, ctx, setExit);

  // `sheet-cat convert ... | head`: o leitor fechou o pipe; encerrar em silêncio.
  const onStdoutError = (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') throw error;
  };
  io.stdout.on('error', onStdoutError);
  try {
    await program.parseAsync(argv);
    return exitCode;
  } catch (error) {
    if (isEpipe(error)) return ExitCode.Ok;
    if (error instanceof CommanderError) return error.exitCode === 0 ? ExitCode.Ok : ExitCode.Usage;
    if (error instanceof UsageError) {
      ctx.log(ctx.colors.red(`✖ erro: ${error.message}`));
      return ExitCode.Usage;
    }
    ctx.log(ctx.colors.red(`✖ erro inesperado: ${(error as Error).stack ?? String(error)}`));
    return ExitCode.Usage;
  } finally {
    io.stdout.off('error', onStdoutError);
  }
}

function isEpipe(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'EPIPE';
}

function isEntrypoint(): boolean {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  main().then((code) => {
    process.exitCode = code;
  });
}
