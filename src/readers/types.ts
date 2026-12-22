export type CellValue = string | number | boolean | Date | null;

/** Uma linha crua da planilha, indexada pelo nome (único) da coluna. */
export interface RawRow {
  /** Número da linha na planilha original (1 = primeira linha do arquivo). */
  line: number;
  values: Record<string, CellValue>;
  columnCount?: { expected: number; actual: number };
}

export type SheetFormat = 'csv' | 'xlsx';

export interface SheetMeta {
  format: SheetFormat;
  encoding?: string;
  delimiter?: string;
  sheet?: string;
  sheets?: string[];
  headerLine: number;
}

export interface SheetSource {
  headers: string[];
  meta: SheetMeta;
  /** Itera as linhas de dados por streaming. Só pode ser consumido uma vez. */
  rows(): AsyncIterable<RawRow>;
  /** Libera recursos (arquivos abertos). Idempotente. */
  close(): Promise<void>;
}

export interface ReadOptions {
  /** Registra divergências entre a quantidade de campos e o cabeçalho do CSV. */
  checkColumns?: boolean;
  /** Força o encoding do CSV (ex.: latin1, utf-8). */
  encoding?: string;
  /** Força o delimitador do CSV. */
  delimiter?: string;
  /** Nome ou índice (1-based) da aba do XLSX. */
  sheet?: string;
}
