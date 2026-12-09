import { describe, expect, it } from 'vitest';
import { mapRow } from '../../../src/mapping/mapper';
import type { RawRow } from '../../../src/readers/types';
import { createValidator, type ValidatorProfile } from '../../../src/validate/validator';

const profile: ValidatorProfile = { required: ['sku', 'name', 'price'], defaults: {}, units: { weight: 'kg', length: 'cm' } };
const mapping = { sku: 'SKU', name: 'Nome', price: 'Preço', list_price: 'De', ean: 'EAN', ncm: 'NCM', active: 'Ativo', weight_kg: 'Peso' };

const row = (line: number, values: Record<string, string>): RawRow => ({ line, values });
const validate = (validator: ReturnType<typeof createValidator>, line: number, values: Record<string, string>) =>
  validator.validate(mapRow(row(line, values), mapping));

describe('createValidator', () => {
  it('normaliza e aceita uma linha válida', () => {
    const v = createValidator(profile);
    const result = validate(v, 2, { SKU: ' A-1 ', Nome: 'Produto', Preço: 'R$ 1.234,56', EAN: '7891000100103', NCM: '6404.11.00', Ativo: 'sim', Peso: '500g' });
    expect(result).toEqual({
      ok: true,
      line: 2,
      product: { sku: 'A-1', name: 'Produto', price: 1234.56, ean: '7891000100103', ncm: '64041100', active: true, weight_kg: 0.5 },
      warnings: [],
    });
  });

  it('detecta SKU duplicado entre linhas distantes', () => {
    const v = createValidator(profile);
    expect(validate(v, 2, { SKU: 'DUP', Nome: 'a', Preço: '1' }).ok).toBe(true);
    for (let line = 3; line < 5000; line++) validate(v, line, { SKU: `S${line}`, Nome: 'x', Preço: '1' });
    const result = validate(v, 5000, { SKU: 'DUP', Nome: 'b', Preço: '1' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues).toEqual([
        {
          line: 5000,
          field: 'sku',
          column: 'SKU',
          value: 'DUP',
          sku: 'DUP',
          code: 'duplicate_sku',
          severity: 'error',
          message: 'SKU "DUP" duplicado (primeira ocorrência na linha 2)',
        },
      ]);
    }
  });

  it('acumula vários erros na mesma linha, na ordem dos campos', () => {
    const v = createValidator(profile);
    const result = validate(v, 7, { SKU: 'X', Nome: '', Preço: 'abc', EAN: '123', Ativo: 'talvez' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((i) => [i.field, i.code])).toEqual([
        ['name', 'required'],
        ['price', 'invalid_format'],
        ['ean', 'invalid_ean'],
        ['active', 'invalid_format'],
      ]);
      expect(result.issues.every((i) => i.sku === 'X' && i.line === 7)).toBe(true);
    }
  });

  it('não repete "obrigatório" para campo com formato inválido', () => {
    const v = createValidator(profile);
    const result = validate(v, 2, { SKU: 'X', Nome: 'n', Preço: 'abc' });
    expect(!result.ok && result.issues.map((i) => i.code)).toEqual(['invalid_format']);
  });

  it('SKU vazio é erro', () => {
    const result = validate(createValidator(profile), 3, { SKU: '  ', Nome: 'n', Preço: '1' });
    expect(!result.ok && result.issues[0]?.message).toBe('SKU é obrigatório e está vazio');
  });

  it('aviso não rejeita a linha', () => {
    const result = validate(createValidator(profile), 2, { SKU: 'X', Nome: 'n', Preço: '20', De: '10' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toMatchObject({ code: 'list_price_below_price', severity: 'warning', column: 'De', value: '10' });
    }
  });

  it('preço negativo é erro', () => {
    const result = validate(createValidator(profile), 2, { SKU: 'X', Nome: 'n', Preço: '-1' });
    expect(!result.ok && result.issues[0]?.message).toBe('preço não pode ser negativo (-1,00)');
  });

  it('aplica valores padrão do perfil em células vazias', () => {
    const v = createValidator({ ...profile, defaults: { active: true, name: 'Sem nome' } });
    const result = validate(v, 2, { SKU: 'X', Nome: '', Preço: '1', Ativo: '' });
    expect(result.ok && result.product).toEqual({ sku: 'X', name: 'Sem nome', price: 1, active: true });
  });

  it('usa as unidades do perfil', () => {
    const v = createValidator({ ...profile, units: { weight: 'g', length: 'mm' } });
    const result = validate(v, 2, { SKU: 'X', Nome: 'n', Preço: '1', Peso: '250' });
    expect(result.ok && result.product.weight_kg).toBe(0.25);
  });

  it('aceita regras extras', () => {
    const v = createValidator(profile, [
      (p) => (p.name && p.name.length < 3 ? [{ field: 'name', code: 'invalid_format', severity: 'warning', message: 'nome curto' }] : []),
    ]);
    const result = validate(v, 2, { SKU: 'X', Nome: 'ab', Preço: '1' });
    expect(result.ok && result.warnings[0]?.message).toBe('nome curto');
  });
});
