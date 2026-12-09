import { describe, expect, it } from 'vitest';
import { normalizeBoolean } from '../../../src/normalize';

describe('normalizeBoolean', () => {
  it.each(['sim', 'SIM', 'S', '1', 'true', 'Verdadeiro', 'yes', 'x', 'Ativo', 1, true])('%s → true', (input) => {
    expect(normalizeBoolean(input)).toEqual({ ok: true, value: true });
  });

  it.each(['não', 'nao', 'NÃO', 'n', '0', 'false', 'Inativo', 'no', 0, false])('%s → false', (input) => {
    expect(normalizeBoolean(input)).toEqual({ ok: true, value: false });
  });

  it('rejeita valores desconhecidos com mensagem útil', () => {
    expect(normalizeBoolean('talvez')).toEqual({ ok: false, message: '"talvez" não é um valor booleano (use sim/não, 1/0, true/false)' });
    expect(normalizeBoolean(2).ok).toBe(false);
  });

  it('vazio vira undefined', () => {
    expect(normalizeBoolean(' ')).toEqual({ ok: true, value: undefined });
  });
});
