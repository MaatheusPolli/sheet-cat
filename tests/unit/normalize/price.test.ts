import { describe, expect, it } from 'vitest';
import { normalizeInteger, normalizePrice, parseDecimal } from '../../../src/normalize';

describe('normalizePrice', () => {
  it.each([
    ['1.234,56', 1234.56],
    ['R$ 1.234,56', 1234.56],
    ['R$10,00', 10],
    ['10,5', 10.5],
    ['10.5', 10.5],
    ['1,234.56', 1234.56],
    ['1.500', 1500],
    ['0.500', 0.5],
    ['1.234.567,8', 1234567.8],
    ['1,234,567', 1234567],
    ['  99,999 ', 100],
    ['-10,00', -10],
    ['(5,00)', -5],
    ['US$ 3.50', 3.5],
    ['.5', 0.5],
    ['1234', 1234],
  ])('%s → %d', (input, expected) => {
    expect(normalizePrice(input)).toEqual({ ok: true, value: expected });
  });

  it('aceita números vindos do XLSX sem reinterpretar o ponto', () => {
    expect(normalizePrice(1.234)).toEqual({ ok: true, value: 1.23 });
    expect(normalizePrice(199.9)).toEqual({ ok: true, value: 199.9 });
  });

  it.each(['dez reais', '1,2,3', '1.23.4', '12a', '1.234,5,6', '1,23.4.5', 'R$'])('rejeita "%s"', (input) => {
    const result = normalizePrice(input);
    expect(result.ok).toBe(false);
  });

  it('mensagem de erro cita o valor', () => {
    expect(normalizePrice('dez reais')).toEqual({ ok: false, message: '"dez reais" não é um preço válido (ex.: 1.234,56)' });
  });

  it('vazio vira undefined', () => {
    expect(normalizePrice('   ')).toEqual({ ok: true, value: undefined });
    expect(normalizePrice(null)).toEqual({ ok: true, value: undefined });
  });

  it('rejeita NaN/Infinity numéricos', () => {
    expect(normalizePrice(Number.NaN).ok).toBe(false);
  });
});

describe('parseDecimal', () => {
  it('trata sinal duplo como positivo', () => {
    expect(parseDecimal('(-5)')).toBe(5);
  });
});

describe('normalizeInteger', () => {
  it.each([
    ['10', 10],
    ['1.000', 1000],
    ['10,0', 10],
    [7, 7],
  ])('%s → %d', (input, expected) => {
    expect(normalizeInteger(input)).toEqual({ ok: true, value: expected });
  });

  it.each(['10,5', 'muitos', 2.5])('rejeita %s', (input) => {
    expect(normalizeInteger(input).ok).toBe(false);
  });

  it('vazio vira undefined', () => {
    expect(normalizeInteger('')).toEqual({ ok: true, value: undefined });
  });
});
