import type { Writable } from 'node:stream';
import { createJsonArrayWriter } from './json-array';
import type { CatalogWriter } from './types';

/** JSON genérico: o modelo canônico como está (grupos com `variations`). */
export function createJsonWriter(stream: Writable): CatalogWriter {
  return createJsonArrayWriter(stream, (entry) => entry);
}
