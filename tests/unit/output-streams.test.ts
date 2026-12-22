import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AtomicFile } from '../../src/cli/output-file';
import { endStream, writeChunk } from '../../src/writers/stream';
import { tempDir } from '../helpers';

describe('publicação atômica de arquivos', () => {
  let tmp: ReturnType<typeof tempDir>;
  beforeEach(() => { tmp = tempDir(); });
  afterEach(() => { tmp.cleanup(); });

  it('preserva um destino criado por outro processo entre a abertura e a publicação', async () => {
    const destination = join(tmp.path, 'catalogo.json');
    const file = await AtomicFile.create(destination);
    try {
      await writeChunk(file.stream, 'novo');
      await writeFile(destination, 'concorrente');
      await expect(file.commit()).rejects.toThrow('já existe');
    } finally {
      await file.discard();
    }
    expect(await readFile(destination, 'utf8')).toBe('concorrente');
    expect(await readdir(tmp.path)).toEqual(['catalogo.json']);
  });

  it('remove o temporário de uma gravação interrompida sem substituir o catálogo', async () => {
    const destination = join(tmp.path, 'catalogo.json');
    await writeFile(destination, 'anterior');
    const file = await AtomicFile.create(destination);
    try {
      file.stream.destroy();
      await expect(file.commit(true)).rejects.toThrow('gravação do arquivo temporário foi interrompida');
    } finally {
      await file.discard();
    }
    expect(await readFile(destination, 'utf8')).toBe('anterior');
    expect(await readdir(tmp.path)).toEqual(['catalogo.json']);
  });
});

describe('streams de saída', () => {
  it('aguarda drain quando a escrita recebe backpressure e remove os listeners', async () => {
    let release: (() => void) | undefined;
    const stream = new Writable({
      highWaterMark: 1,
      write(_chunk, _encoding, callback) { release = callback; },
    });
    let completed = false;
    const write = writeChunk(stream, 'x').then(() => { completed = true; });
    await Promise.resolve();
    expect(completed).toBe(false);
    release?.();
    await write;
    expect(stream.listenerCount('drain')).toBe(0);
    expect(stream.listenerCount('error')).toBe(0);
    expect(stream.listenerCount('close')).toBe(0);
    await endStream(stream);
  });

  it('rejeita se o consumidor fechar antes do drain', async () => {
    const stream = new PassThrough({ highWaterMark: 1 });
    const write = writeChunk(stream, 'entrada');
    stream.destroy();
    await expect(write).rejects.toThrow('stream de saída foi fechado');
    expect(stream.listenerCount('drain')).toBe(0);
    await expect(writeChunk(stream, 'outra entrada')).rejects.toThrow('stream de saída foi fechado');
  });

  it('propaga a falha da escrita pendente e das escritas seguintes', async () => {
    const failure = new Error('falha de escrita');
    const stream = new Writable({
      highWaterMark: 1,
      write(_chunk, _encoding, callback) { callback(failure); },
    });
    const closed = new Promise<void>((resolve) => stream.once('close', resolve));
    await expect(writeChunk(stream, 'entrada')).rejects.toBe(failure);
    await closed;
    await expect(writeChunk(stream, 'outra entrada')).rejects.toBe(failure);
  });

  it('propaga falha de flush e remove listeners de finalização', async () => {
    const failure = new Error('falha de flush');
    const stream = new Writable({
      write(_chunk, _encoding, callback) { callback(); },
      final(callback) { callback(failure); },
    });
    const closed = new Promise<void>((resolve) => stream.once('close', resolve));
    await expect(endStream(stream)).rejects.toBe(failure);
    await closed;
    expect(stream.listenerCount('error')).toBe(0);
  });

  it('mantém o stream de saída padrão aberto', async () => {
    const finished = process.stdout.writableEnded;
    await endStream(process.stdout);
    expect(process.stdout.writableEnded).toBe(finished);
  });
});
