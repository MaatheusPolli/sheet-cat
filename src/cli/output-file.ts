import { randomUUID } from 'node:crypto';
import { createReadStream, type WriteStream } from 'node:fs';
import { link, open, realpath, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { UsageError } from '../errors';

export async function assertDistinctPaths(first: string, second: string, message: string): Promise<void> {
  async function canonical(path: string): Promise<string> {
    const resolved = await realpath(path).catch(async () => {
      const parent = await realpath(dirname(path)).catch(() => dirname(path));
      return join(parent, basename(path));
    });
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }
  const [a, b] = await Promise.all([canonical(first), canonical(second)]);
  if (a === b) throw new UsageError(message);
}

/**
 * Arquivo gravado de forma atômica: escreve em um temporário ao lado do destino
 * e só renomeia no commit. Uma execução que falha (ou --strict) nunca deixa
 * uma saída pela metade — nem destrói a anterior.
 */
export class AtomicFile {
  private readonly closed: Promise<void>;

  private constructor(readonly path: string | undefined, private readonly tempPath: string, readonly stream: WriteStream) {
    // O erro fica disponível em stream.errored até o fechamento.
    stream.on('error', () => undefined);
    this.closed = new Promise((resolve) => stream.once('close', resolve));
  }

  static async create(path?: string): Promise<AtomicFile> {
    const tempPath = join(path ? dirname(path) : tmpdir(), `.sheet-cat-${randomUUID()}.tmp`);
    const handle = await open(tempPath, 'wx', 0o600);
    return new AtomicFile(path, tempPath, handle.createWriteStream());
  }

  async commit(force?: boolean): Promise<void> {
    await this.finished();
    if (!this.path) return;
    if (force) await rename(this.tempPath, this.path);
    else {
      try {
        await link(this.tempPath, this.path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        throw new UsageError(`"${this.path}" já existe; use --force para sobrescrever`);
      }
    }
  }

  /** Copia o conteúdo para outro stream (ex.: stdout) e remove o temporário. */
  async copyTo(target: NodeJS.WritableStream): Promise<void> {
    await this.finished();
    await pipeline(createReadStream(this.tempPath), target, { end: false });
    await this.discard();
  }

  async discard(): Promise<void> {
    if (!this.stream.closed) this.stream.destroy();
    await this.closed;
    await rm(this.tempPath, { force: true });
  }

  private async finished(): Promise<void> {
    if (!this.stream.destroyed && !this.stream.writableEnded) this.stream.end();
    await this.closed;
    if (this.stream.errored) throw this.stream.errored;
    if (!this.stream.writableFinished) throw new Error('a gravação do arquivo temporário foi interrompida');
  }
}

/** Descarta tudo (usado no --dry-run para exercitar a conversão sem gravar). */
export function nullSink(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}
