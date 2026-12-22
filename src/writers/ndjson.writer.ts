import type { Writable } from 'node:stream';
import { endStream, writeChunk } from './stream';
import type { CatalogWriter } from './types';

export function createNdjsonWriter(stream: Writable): CatalogWriter {
  return {
    write: (entry) => writeChunk(stream, JSON.stringify(entry) + '\n'),
    end: () => endStream(stream),
  };
}
