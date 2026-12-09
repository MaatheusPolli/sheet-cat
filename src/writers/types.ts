import type { CatalogEntry } from '../domain/product';

export interface CatalogWriter {
  write(entry: CatalogEntry): Promise<void>;
  end(): Promise<void>;
}
