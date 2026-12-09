import { once } from 'node:events';
import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';

/** Escreve respeitando backpressure. */
export async function writeChunk(stream: Writable, chunk: string): Promise<void> {
  if (stream.errored) throw stream.errored;
  if (stream.destroyed) throw new Error('o stream de saída foi fechado');
  if (!stream.write(chunk)) await once(stream, 'drain');
}

/** Finaliza o stream e espera o flush (sem fechar stdout/stderr). */
export async function endStream(stream: Writable): Promise<void> {
  if (stream === (process.stdout as unknown) || stream === (process.stderr as unknown)) return;
  const completion = finished(stream, { readable: false, cleanup: true });
  stream.end();
  await completion;
}
