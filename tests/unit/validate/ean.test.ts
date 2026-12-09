import { describe, expect, it } from 'vitest';
import { ean13CheckDigit, isValidEan13 } from '../../../src/validate/validator';
import { eanRule } from '../../../src/validate/rules/ean';
import { ncmRule } from '../../../src/validate/rules/ncm';

const ctx = { line: 2, invalidFields: new Set<never>() };

describe('EAN-13', () => {
  it.each(['7891000100103', '4006381333931', '0012345678905'])('%s é válido', (code) => {
    expect(isValidEan13(code)).toBe(true);
  });

  it.each(['7891000100104', '789100010010', '78910001001033', 'ABCDEFGHIJKLM'])('%s é inválido', (code) => {
    expect(isValidEan13(code)).toBe(false);
  });

  it('calcula o dígito verificador', () => {
    expect(ean13CheckDigit('789100010010')).toBe(3);
    expect(ean13CheckDigit('400638133393')).toBe(1);
  });

  it.each([
    ['789100', '"789100" não é um EAN-13 válido (13 dígitos esperados, encontrados 6)'],
    ['7891000100104', '"7891000100104" não é um EAN-13 válido (dígito verificador deveria ser 3)'],
    ['789A000100103', '"789A000100103" não é um EAN-13 válido (apenas dígitos são permitidos)'],
  ])('mensagem para %s', (ean, message) => {
    expect(eanRule({ sku: 'X', ean }, ctx)).toEqual([{ field: 'ean', code: 'invalid_ean', severity: 'error', message }]);
  });

  it('ignora EAN vazio ou que já falhou na normalização', () => {
    expect(eanRule({ sku: 'X' }, ctx)).toEqual([]);
    expect(eanRule({ sku: 'X', ean: '1' }, { line: 2, invalidFields: new Set(['ean'] as const) })).toEqual([]);
  });
});

describe('NCM', () => {
  it('aceita 8 dígitos', () => {
    expect(ncmRule({ sku: 'X', ncm: '64041100' }, ctx)).toEqual([]);
  });

  it.each([
    ['950662', '"950662" não é um NCM válido (8 dígitos esperados, encontrados 6)'],
    ['6404AB00', '"6404AB00" não é um NCM válido (apenas dígitos são permitidos)'],
  ])('rejeita %s', (ncm, message) => {
    expect(ncmRule({ sku: 'X', ncm }, ctx)[0]?.message).toBe(message);
  });
});
