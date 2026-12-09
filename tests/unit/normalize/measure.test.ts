import { describe, expect, it } from 'vitest';
import { normalizeLength, normalizeWeight } from '../../../src/normalize';

describe('normalizeWeight (kg)', () => {
  it.each([
    ['1,5 kg', 1.5],
    ['1500g', 1.5],
    ['1500 g', 1.5],
    ['850 gr', 0.85],
    ['2 kgs', 2],
    ['1 lb', 0.4536],
    ['16 oz', 0.4536],
    ['500mg', 0.0005],
    ['0,3', 0.3],
    ['1.2 Kg.', 1.2],
  ])('%s → %d', (input, expected) => {
    expect(normalizeWeight(input)).toEqual({ ok: true, value: expected });
  });

  it('usa a unidade padrão do perfil quando não há unidade', () => {
    expect(normalizeWeight('850', 'g')).toEqual({ ok: true, value: 0.85 });
    expect(normalizeWeight(850, 'g')).toEqual({ ok: true, value: 0.85 });
    expect(normalizeWeight(1.234)).toEqual({ ok: true, value: 1.234 });
  });

  it.each([
    ['abc', '"abc" não é um peso válido (ex.: 1,5 kg ou 1500g)'],
    ['10 toneladas', 'unidade "toneladas" desconhecida em "10 toneladas"'],
    ['-1 kg', '"-1 kg" não pode ser negativo'],
    [-1, '"-1" não pode ser negativo'],
    [Infinity, '"Infinity" não é um peso válido (ex.: 1,5 kg ou 1500g)'],
  ])('rejeita %s', (input, message) => {
    expect(normalizeWeight(input)).toEqual({ ok: false, message });
  });

  it('vazio vira undefined', () => {
    expect(normalizeWeight('')).toEqual({ ok: true, value: undefined });
  });
});

describe('normalizeLength (cm)', () => {
  it.each([
    ['12,5 cm', 12.5],
    ['125mm', 12.5],
    ['1,2 m', 120],
    ['10"', 25.4],
    ['2 pol', 5.08],
    ['30', 30],
  ])('%s → %d', (input, expected) => {
    expect(normalizeLength(input)).toEqual({ ok: true, value: expected });
  });

  it('usa a unidade padrão do perfil', () => {
    expect(normalizeLength('300', 'mm')).toEqual({ ok: true, value: 30 });
  });

  it('rejeita texto', () => {
    expect(normalizeLength('grande').ok).toBe(false);
  });
});
