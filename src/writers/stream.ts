import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';

/** Escreve respeitando backpressure. */
export async function writeChunk(stream: Writable, chunk: string): Promise<void> {
  if (stream.errored) throw stream.errored;
  if (stream.destroyed) throw new Error('o stream de saída foi fechado');
  if (stream.write(chunk)) return;
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      stream.off('drain', onDrain);
      stream.off('close', onClose);
      stream.off('error', onError);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => onError(stream.errored ?? new Error('o stream de saída foi fechado'));
    stream.once('drain', onDrain);
    stream.once('close', onClose);
    stream.once('error', onError);
  });
}

/** Finaliza o stream e espera o flush (sem fechar stdout/stderr). */
export async function endStream(stream: Writable): Promise<void> {
  if (stream === (process.stdout as unknown) || stream === (process.stderr as unknown)) return;
  const completion = finished(stream, { readable: false, cleanup: true });
  stream.end();
  await completion;
}
