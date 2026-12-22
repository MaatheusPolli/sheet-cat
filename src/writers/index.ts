import type { Writable } from 'node:stream';
import type { OutputFormat } from '../mapping/profile';
import { createCsvWriter } from './csv.writer';
import { createJsonWriter } from './json.writer';
import { createNdjsonWriter } from './ndjson.writer';
import { createTrayWriter } from './tray.writer';
import type { CatalogWriter } from './types';
import { createVtexWriter } from './vtex.writer';

export function createWriter(format: OutputFormat, stream: Writable): CatalogWriter {
  switch (format) {
    case 'json':
      return createJsonWriter(stream);
    case 'ndjson':
      return createNdjsonWriter(stream);
    case 'csv':
      return createCsvWriter(stream);
    case 'vtex':
      return createVtexWriter(stream);
    case 'tray':
      return createTrayWriter(stream);
  }
}

export { createCsvWriter, flattenEntry } from './csv.writer';
export { createJsonWriter } from './json.writer';
export { createTrayWriter, toTrayEntry } from './tray.writer';
export type { CatalogWriter } from './types';
export { createVtexWriter, toVtexProduct } from './vtex.writer';
