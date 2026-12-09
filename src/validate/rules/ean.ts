import type { Rule } from './types';

/** Dígito verificador EAN-13/GTIN: pesos 1 e 3 alternados a partir da esquerda. */
export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

export const eanRule: Rule = (product, { invalidFields }) => {
  const ean = product.ean;
  if (ean === undefined || invalidFields.has('ean')) return [];
  let reason: string | undefined;
  if (!/^\d+$/.test(ean)) reason = 'apenas dígitos são permitidos';
  else if (ean.length !== 13) reason = `13 dígitos esperados, encontrados ${ean.length}`;
  else {
    const expected = ean13CheckDigit(ean.slice(0, 12));
    if (expected !== Number(ean[12])) reason = `dígito verificador deveria ser ${expected}`;
  }
  return reason ? [{ field: 'ean', code: 'invalid_ean', severity: 'error', message: `"${ean}" não é um EAN-13 válido (${reason})` }] : [];
};
