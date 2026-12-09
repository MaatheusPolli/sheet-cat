import { FIELD_SPECS, type ProductField } from '../domain/product';
import type { CellValue } from '../readers/types';
import { normalizeBoolean } from './boolean';
import { normalizeDigits } from './digits';
import { normalizeLength, normalizeWeight, type LengthUnit, type WeightUnit } from './measure';
import { normalizeInteger, normalizePrice } from './price';
import { normalizeList, normalizeText } from './text';
import type { NormalizeResult } from './types';

export interface NormalizeOptions {
  weightUnit?: WeightUnit;
  lengthUnit?: LengthUnit;
}

export type FieldValue = string | number | boolean | string[];

export function normalizeField(field: ProductField, input: CellValue, options: NormalizeOptions = {}): NormalizeResult<FieldValue> {
  switch (FIELD_SPECS[field].type) {
    case 'text':
      return normalizeText(input);
    case 'price':
      return normalizePrice(input);
    case 'integer':
      return normalizeInteger(input);
    case 'weight':
      return normalizeWeight(input, options.weightUnit);
    case 'length':
      return normalizeLength(input, options.lengthUnit);
    case 'boolean':
      return normalizeBoolean(input);
    case 'digits':
      return normalizeDigits(input);
    case 'list':
      return normalizeList(input);
  }
}

export { normalizeBoolean } from './boolean';
export { normalizeDigits } from './digits';
export { normalizeLength, normalizeWeight, type LengthUnit, type WeightUnit } from './measure';
export { normalizeInteger, normalizePrice, parseDecimal } from './price';
export { cleanText, normalizeList, normalizeText } from './text';
export type { NormalizeResult } from './types';
