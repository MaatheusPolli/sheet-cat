import { describe, expect, it } from 'vitest';
import { autoMap } from '../../src/mapping/auto-map';
import { loadProfile } from '../../src/mapping/profile';
import { compactKey, levenshtein, normalizeHeader, similarity } from '../../src/mapping/similarity';

const generic = await loadProfile('generic');

describe('similarity', () => {
  it('normaliza cabeçalhos', () => {
    expect(normalizeHeader('  Cód._Produto ')).toBe('cod produto');
    expect(compactKey('PREÇO VENDA')).toBe('precovenda');
  });

  it('levenshtein', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('abc', '')).toBe(3);
    expect(levenshtein('abc', 'abc')).toBe(0);
  });

  it('igualdade ignorando acento/caixa/pontuação vale 1', () => {
    expect(similarity('PREÇO VENDA', 'Preço Venda')).toBe(1);
    expect(similarity('cod_produto', 'Cód. Produto')).toBe(1);
  });

  it('entende abreviações', () => {
    expect(similarity('Cod.Prod', 'Código Produto')).toBeGreaterThanOrEqual(0.9);
    expect(similarity('Desc', 'Descrição')).toBeGreaterThan(0.9);
  });

  it('textos diferentes pontuam baixo', () => {
    expect(similarity('Fornecedor', 'EAN')).toBeLessThan(0.3);
    expect(similarity('', 'EAN')).toBe(0);
  });
});

describe('autoMap', () => {
  it('mapeia colunas com nomes torturados', () => {
    const headers = ['Cod.Prod', 'PREÇO VENDA', 'Cód. Barras', 'Classif. Fiscal', 'Peso (kg)', 'Fabricante', 'Nome Produto'];
    const { mapping } = autoMap(headers, generic.columns);
    expect(mapping).toMatchObject({
      sku: 'Cod.Prod',
      price: 'PREÇO VENDA',
      ean: 'Cód. Barras',
      ncm: 'Classif. Fiscal',
      weight_kg: 'Peso (kg)',
      brand: 'Fabricante',
      name: 'Nome Produto',
    });
  });

  it('cada campo é usado uma única vez', () => {
    const { mapping, suggestions } = autoMap(['Preço', 'Preco'], generic.columns);
    expect(mapping.price).toBe('Preço');
    expect(suggestions[1]?.field).not.toBe('price');
  });

  it('marca como ambígua a sugestão de baixa confiança e oferece alternativas', () => {
    const { suggestions } = autoMap(['Descrição do Item'], generic.columns);
    expect(suggestions[0]).toMatchObject({ header: 'Descrição do Item', ambiguous: true });
    expect(suggestions[0]?.field).toBeDefined();
  });

  it('marca como ambígua quando dois campos quase empatam', () => {
    const { suggestions } = autoMap(['Preço Custo Venda'], generic.columns);
    expect(suggestions[0]?.ambiguous).toBe(true);
    expect(suggestions[0]?.alternatives.length).toBeGreaterThan(0);
  });

  it('ignora colunas sem correspondência', () => {
    const { suggestions, mapping } = autoMap(['Observação Interna'], generic.columns);
    expect(suggestions[0]?.field).toBeUndefined();
    expect(suggestions[0]?.ambiguous).toBe(false);
    expect(mapping).toEqual({});
  });

  it('usa o nome do campo e o rótulo mesmo sem vocabulário', () => {
    expect(autoMap(['sku', 'preço'], {}).mapping).toEqual({ sku: 'sku', price: 'preço' });
  });
});
