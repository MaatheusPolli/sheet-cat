import type { Writable } from 'node:stream';
import type { CatalogEntry } from '../domain/product';
import { endStream, writeChunk } from './stream';
import type { CatalogWriter } from './types';

/** Array JSON escrito item a item (não monta o documento inteiro em memória). */
export function createJsonArrayWriter(stream: Writable, map: (entry: CatalogEntry) => unknown): CatalogWriter {
  let count = 0;
  return {
    async write(entry) {
      const body = JSON.stringify(map(entry), null, 2).replace(/\n/g, '\n  ');
      await writeChunk(stream, `${count++ === 0 ? '[\n' : ',\n'}  ${body}`);
    },
    async end() {
      await writeChunk(stream, count === 0 ? '[]\n' : '\n]\n');
      await endStream(stream);
    },
  };
}
