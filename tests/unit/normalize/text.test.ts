import { describe, expect, it } from 'vitest';
import { normalizeField } from '../../../src/normalize';
import { cleanText, normalizeDigits, normalizeList, normalizeText } from '../../../src/normalize';
import { cellToString } from '../../../src/normalize/text';

describe('normalizeText', () => {
  it('faz trim, colapsa espaços e remove invisíveis', () => {
    expect(normalizeText('  Tênis  Corrida​   Pro  ')).toEqual({ ok: true, value: 'Tênis Corrida Pro' });
  });

  it('preserva quebras de linha, limpando espaços ao redor', () => {
    expect(cleanText('linha 1  \n   linha 2')).toBe('linha 1\nlinha 2');
  });

  it('normaliza para NFC (acentos decompostos)', () => {
    expect(cleanText('Café')).toBe('Café');
  });

  it('converte números e datas em texto', () => {
    expect(normalizeText(123)).toEqual({ ok: true, value: '123' });
    expect(cellToString(new Date('2024-01-02T00:00:00Z'))).toBe('2024-01-02T00:00:00.000Z');
  });

  it('só espaços invisíveis vira undefined', () => {
    expect(normalizeText('​')).toEqual({ ok: true, value: undefined });
    expect(normalizeText(null)).toEqual({ ok: true, value: undefined });
  });
});

describe('normalizeList', () => {
  it('separa por |, ; e quebra de linha', () => {
    expect(normalizeList('a.jpg| b.jpg ;c.jpg\nd.jpg')).toEqual({ ok: true, value: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'] });
  });

  it('lista vazia vira undefined', () => {
    expect(normalizeList(' | ; ')).toEqual({ ok: true, value: undefined });
    expect(normalizeList('')).toEqual({ ok: true, value: undefined });
  });
});

describe('normalizeDigits', () => {
  it.each([
    ['6404.11.00', '64041100'],
    ['789-1000-100103', '7891000100103'],
    [' 7891000100103 ', '7891000100103'],
    [7891000100103, '7891000100103'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeDigits(input)).toEqual({ ok: true, value: expected });
  });

  it('detecta EAN em notação científica', () => {
    expect(normalizeDigits('7,89100E+12')).toEqual({
      ok: false,
      message: '"7,89100E+12" está em notação científica e perdeu dígitos; formate a coluna como texto',
    });
  });

  it('detecta número que perdeu precisão no XLSX', () => {
    expect(normalizeDigits(1e20).ok).toBe(false);
  });

  it('mantém texto não numérico para a validação apontar', () => {
    expect(normalizeDigits('ABC123')).toEqual({ ok: true, value: 'ABC123' });
  });

  it('vazio vira undefined', () => {
    expect(normalizeDigits('')).toEqual({ ok: true, value: undefined });
  });
});

describe('normalizeField', () => {
  it('despacha pelo tipo do campo', () => {
    expect(normalizeField('price', '1,50')).toEqual({ ok: true, value: 1.5 });
    expect(normalizeField('stock', '3')).toEqual({ ok: true, value: 3 });
    expect(normalizeField('weight_kg', '500', { weightUnit: 'g' })).toEqual({ ok: true, value: 0.5 });
    expect(normalizeField('height_cm', '1 m')).toEqual({ ok: true, value: 100 });
    expect(normalizeField('active', 'sim')).toEqual({ ok: true, value: true });
    expect(normalizeField('ncm', '1234.56.78')).toEqual({ ok: true, value: '12345678' });
    expect(normalizeField('images', 'a|b')).toEqual({ ok: true, value: ['a', 'b'] });
    expect(normalizeField('name', ' x ')).toEqual({ ok: true, value: 'x' });
  });
});
