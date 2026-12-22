import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import type { DatabaseSync } from 'node:sqlite';
import type { Product } from '../domain/product';
import { UsageError } from '../errors';
import { catalogProducts, compareProduct, duplicateSku, type CatalogComparison, type CatalogEntries, type CompareOptions } from './compare-catalogs';

type ChangedProduct = CatalogComparison['changed'][number];

export interface ComparisonView {
  added: Iterable<string>;
  removed: Iterable<string>;
  changed: Iterable<ChangedProduct>;
  counts: { added: number; removed: number; changed: number };
  unchanged: number;
}

// Ordena como o JavaScript, inclusive com caracteres suplementares e NUL.
const skuKey = (sku: string) => Buffer.from(sku, 'utf16le').swap16();

export async function compareOnDisk(
  before: CatalogEntries,
  after: CatalogEntries,
  options: CompareOptions,
  consume: (result: ComparisonView) => Promise<void>,
): Promise<void> {
  const sqlite = await import('node:sqlite').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error;
    throw new UsageError('--disk exige SQLite no Node.js. Use Node 22.13+ ou habilite --experimental-sqlite no Node 22.12.');
  });
  const directory = await mkdtemp(join(tmpdir(), 'sheet-cat-compare-'));
  let db: DatabaseSync | undefined;
  try {
    db = new sqlite.DatabaseSync(join(directory, 'catalogs.sqlite'));
    db.exec(`
      PRAGMA cache_size = -4096;
      CREATE TABLE products (
        sku BLOB PRIMARY KEY,
        kind TEXT NOT NULL,
        data BLOB
      ) WITHOUT ROWID;
      CREATE INDEX products_kind ON products(kind, sku);
      BEGIN;
    `);
    const insert = db.prepare('INSERT OR IGNORE INTO products VALUES (?, ?, ?)');
    const lookup = db.prepare('SELECT kind, data FROM products WHERE sku = ?');
    const update = db.prepare('UPDATE products SET kind = ?, data = ? WHERE sku = ?');
    const counts = { added: 0, removed: 0, changed: 0 };
    let unchanged = 0;

    for await (const product of catalogProducts(before)) {
      if (insert.run(skuKey(product.sku), 'removed', serialize(product)).changes === 0) {
        throw duplicateSku(product.sku, 'anterior');
      }
      counts.removed++;
    }
    for await (const product of catalogProducts(after)) {
      const key = skuKey(product.sku);
      const old = lookup.get(key);
      if (!old) {
        insert.run(key, 'added', null);
        counts.added++;
        continue;
      }
      if (old.kind !== 'removed') throw duplicateSku(product.sku, 'atual');
      counts.removed--;
      const change = compareProduct(deserialize(old.data as Uint8Array) as Product, product, options);
      if (change) {
        update.run('changed', serialize(change), key);
        counts.changed++;
      } else {
        update.run('unchanged', null, key);
        unchanged++;
      }
    }
    db.exec('COMMIT');

    // Paginação por SKU evita materializar o resultado da consulta inteira.
    const page = db.prepare('SELECT sku, data FROM products WHERE kind = ? AND sku > ? ORDER BY sku LIMIT 64');
    function* results(kind: 'added' | 'removed' | 'changed') {
      let cursor: Uint8Array = Buffer.alloc(0);
      for (;;) {
        const rows = page.all(kind, cursor);
        if (rows.length === 0) return;
        for (const row of rows) {
          cursor = row.sku as Uint8Array;
          yield row;
        }
      }
    }
    function* skus(kind: 'added' | 'removed') {
      for (const { sku } of results(kind)) yield Buffer.from(sku as Uint8Array).swap16().toString('utf16le');
    }
    function* changes() {
      for (const { data } of results('changed')) yield deserialize(data as Uint8Array) as ChangedProduct;
    }
    await consume({ added: skus('added'), removed: skus('removed'), changed: changes(), counts, unchanged });
  } finally {
    try {
      db?.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
