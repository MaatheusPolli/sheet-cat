/**
 * API programática do SheetCat. A CLI é apenas uma casca sobre estas funções:
 *
 * ```ts
 * import { openSheet, loadProfile, resolveMapping, processRows, createWriter } from 'sheet-cat';
 *
 * const profile = await loadProfile('vtex');
 * const source = await openSheet('produtos.xlsx');
 * const { mapping } = resolveMapping(source.headers, profile);
 * const summary = await processRows(source.rows(), {
 *   profile,
 *   mapping,
 *   groupBy: profile.group_by,
 *   writer: createWriter('vtex', createWriteStream('catalogo.json')),
 * });
 * ```
 */
export * from './domain/product';
export * from './domain/issue';
export { UsageError } from './errors';
export { openSheet } from './readers';
export { openCsv } from './readers/csv.reader';
export { openXlsx } from './readers/xlsx.reader';
export { detectDelimiter, detectEncoding, detectFormat } from './readers/detect';
export type { CellValue, RawRow, ReadOptions, SheetMeta, SheetSource } from './readers/types';
export { BUILTIN_PROFILES, OUTPUT_FORMATS, loadProfile, parseProfile, resolveMapping, type OutputFormat, type Profile } from './mapping/profile';
export { autoMap, type AutoMapResult, type AutoMapSuggestion } from './mapping/auto-map';
export { similarity } from './mapping/similarity';
export { mapRow, mapRows, type ColumnMapping, type MappedRow } from './mapping/mapper';
export * from './normalize';
export { createValidator, ean13CheckDigit, isValidEan13, type RowResult, type Rule, type Validator } from './validate/validator';
export { groupVariations } from './transform/group-variations';
export * from './writers';
export { createErrorReport, type ErrorReport, type ReportFormat } from './reporters/error-report';
export { SummaryCollector, type Summary } from './reporters/summary';
export { processRows, runPipeline, type PipelineOptions, type ProcessOptions } from './pipeline';
export { main } from './cli/main';
