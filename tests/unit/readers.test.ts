import iconv from 'iconv-lite';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { UsageError } from '../../src/errors';
import { openSheet } from '../../src/readers';
import { detectDelimiter, detectEncoding, detectFormat, uniqueHeaders, describeDelimiter, assertEncoding } from '../../src/readers/detect';
import type { RawRow, SheetSource } from '../../src/readers/types';
import { toCellValue } from '../../src/readers/xlsx.reader';
import { fixture, tempDir } from '../helpers';

const tmp = tempDir();
afterAll(tmp.cleanup);

async function collect(source: SheetSource): Promise<RawRow[]> {
  const rows: RawRow[] = [];
  for await (const row of source.rows()) rows.push(row);
  return rows;
}

describe('detecção', () => {
  it('formato pela extensão', () => {
    expect(detectFormat('a.CSV')).toBe('csv');
    expect(detectFormat('a.tsv')).toBe('csv');
    expect(detectFormat('a.xlsx')).toBe('xlsx');
    expect(() => detectFormat('a.xls')).toThrow(/não é suportado/);
    expect(() => detectFormat('a.pdf')).toThrow(UsageError);
    expect(() => detectFormat('arquivo')).toThrow(/nenhuma/);
  });

  it('encoding: UTF-8, BOMs UTF-16 e Windows-1252', () => {
    expect(detectEncoding(Buffer.from('Preço;Descrição\n', 'utf8'))).toBe('utf-8');
    expect(detectEncoding(Buffer.from([0xff, 0xfe, 0x41, 0x00]))).toBe('utf-16le');
    expect(detectEncoding(Buffer.from([0xfe, 0xff, 0x00, 0x41]))).toBe('utf-16be');
    expect(detectEncoding(iconv.encode('Preço;Descrição;Ação\nçãõé;ÁÉÍ;ü\n', 'windows-1252'))).toBe('windows-1252');
  });

  it('encoding: UTF-8 cortado no meio de um caractere continua UTF-8', () => {
    const buffer = Buffer.from('aç', 'utf8');
    expect(detectEncoding(buffer.subarray(0, buffer.length - 1))).toBe('utf-8');
  });

  it('assertEncoding', () => {
    expect(assertEncoding('LATIN1')).toBe('latin1');
    expect(() => assertEncoding('klingon')).toThrow(/não suportado/);
  });

  it.each([
    ['a,b,c\n1,2,3\n', ','],
    ['a;b;c\n1;2,5;3\n4;5,5;6\n', ';'],
    ['a\tb\n1\t2\n', '\t'],
    ['a|b\n1|2\n', '|'],
    ['"a;x",b,c\n"1;2",2,3\n', ','],
    ['"nome\ndo produto";preço\r"item\ncom detalhe";2,5\r', ';'],
    ['sozinho\n1\n', ','],
  ])('delimitador de %j', (text, expected) => {
    expect(detectDelimiter(text)).toBe(expected);
  });

  it('descreve delimitadores', () => {
    expect(describeDelimiter('\t')).toBe('tab');
    expect(describeDelimiter('|')).toBe('pipe (|)');
    expect(describeDelimiter(',')).toBe('vírgula (,)');
    expect(describeDelimiter('#')).toBe('"#"');
  });

  it('cabeçalhos únicos e não vazios', () => {
    expect(uniqueHeaders(['Preço', ' Preço ', '', 'a  b'])).toEqual(['Preço', 'Preço (2)', 'Coluna 3', 'a b']);
    expect(uniqueHeaders(['Preço', 'Preço', 'Preço (2)', 'Preço'])).toEqual(['Preço', 'Preço (3)', 'Preço (2)', 'Preço (4)']);
  });
});

describe('CSV reader', () => {
  it.each(['utf-16le', 'utf-16be'])('lê células acentuadas e números de linha em %s com BOM', async (encoding) => {
    const path = join(tmp.path, `bom-${encoding}.csv`);
    writeFileSync(path, iconv.encode('SKU;Nome\r\nA;"Café\r\nEspecial"\r\n\r\nB;Açúcar\r\n', encoding, { addBOM: true }));
    const source = await openSheet(path);
    expect(source.meta).toMatchObject({ encoding, delimiter: ';' });
    const rows = await collect(source);
    expect(rows).toEqual([
      { line: 2, values: { SKU: 'A', Nome: 'Café\r\nEspecial' } },
      { line: 5, values: { SKU: 'B', Nome: 'Açúcar' } },
    ]);
  });

  it('lê CSV Windows-1252 com ponto e vírgula, pula linhas em branco e informa a linha de início', async () => {
    const source = await openSheet(fixture('dirty.csv'));
    expect(source.meta).toMatchObject({ format: 'csv', encoding: 'windows-1252', delimiter: ';', headerLine: 1 });
    expect(source.headers[0]).toBe('Cód. Produto');
    const rows = await collect(source);
    expect(rows.map((r) => r.line)).toEqual([2, 3, 5, 6, 8, 9, 10, 11, 12, 13]);
    expect(rows[1]!.values['Descrição']).toBe('"Tênis leve"\ncom amortecimento');
    expect(rows[0]!.values['Nome do Produto']).toBe('Tênis  Corrida   Pro');
  });

  it('lê TSV UTF-8 com BOM', async () => {
    const source = await openSheet(fixture('accented.tsv'));
    expect(source.meta).toMatchObject({ encoding: 'utf-8', delimiter: '\t' });
    expect(source.headers[0]).toBe('Cod.Prod');
    const rows = await collect(source);
    expect(rows[0]!.values['Cod.Prod']).toBe('AÇÚ-01');
  });

  it('respeita encoding e delimitador forçados', async () => {
    const path = join(tmp.path, 'forced.csv');
    writeFileSync(path, iconv.encode('SKU|Nome\nA|Ação\n', 'latin1'));
    const source = await openSheet(path, { encoding: 'latin1', delimiter: '|' });
    expect(await collect(source)).toEqual([{ line: 2, values: { SKU: 'A', Nome: 'Ação' } }]);
  });

  it('linhas curtas viram null e linhas longas são toleradas', async () => {
    const path = join(tmp.path, 'ragged.csv');
    writeFileSync(path, '\n\nSKU,Nome,Preço\nA\nB,b,1,extra\n');
    const source = await openSheet(path);
    expect(source.meta.headerLine).toBe(3);
    expect(await collect(source)).toEqual([
      { line: 4, values: { SKU: 'A', Nome: null, Preço: null } },
      { line: 5, values: { SKU: 'B', Nome: 'b', Preço: '1' } },
    ]);
  });

  it('arquivo vazio não tem cabeçalhos nem linhas', async () => {
    const path = join(tmp.path, 'empty.csv');
    writeFileSync(path, '');
    const source = await openSheet(path);
    expect(source.headers).toEqual([]);
    expect(await collect(source)).toEqual([]);
  });

  it('rows() só pode ser consumido uma vez; close é idempotente', async () => {
    const source = await openSheet(fixture('clean.csv'));
    await collect(source);
    await expect(collect(source)).rejects.toThrow(/já foi consumido/);
    await source.close();
    await source.close();
  });

  it('interromper a leitura libera o arquivo', async () => {
    const source = await openSheet(fixture('dirty.csv'));
    for await (const row of source.rows()) {
      expect(row.line).toBe(2);
      break;
    }
    await source.close();
  });

  it('arquivo inexistente', async () => {
    await expect(openSheet(join(tmp.path, 'nada.csv'))).rejects.toThrow(/arquivo não encontrado/);
  });
});

describe('XLSX reader', () => {
  it('abre a primeira aba por padrão', async () => {
    const source = await openSheet(fixture('products.xlsx'));
    expect(source.meta).toMatchObject({ format: 'xlsx', sheet: 'Instruções' });
    await source.close();
  });

  it('seleciona a aba por nome (sem diferenciar caixa) e pula linhas em branco', async () => {
    const source = await openSheet(fixture('products.xlsx'), { sheet: 'produtos' });
    expect(source.meta).toMatchObject({ sheet: 'Produtos', headerLine: 2, sheets: ['Instruções', 'Produtos'] });
    expect(source.headers).toEqual(['SKU', 'Nome', 'Preço', 'Estoque', 'EAN', 'NCM', 'Peso', 'Ativo', 'Marca']);
    const rows = await collect(source);
    expect(rows.map((r) => r.line)).toEqual([3, 4, 5, 7]);
    expect(rows[0]!.values).toMatchObject({ Nome: 'Mochila Urbana', Preço: 199.9, Peso: 1.234, Ativo: true });
    expect(rows[1]!.values).toMatchObject({ Preço: 25, EAN: 7891000800201, NCM: 39241000 });
    expect(rows[2]!.values.Marca).toBe('Veloz');
    expect(rows[3]!.values.EAN).toBeNull();
  });

  it('seleciona a aba por número', async () => {
    const source = await openSheet(fixture('products.xlsx'), { sheet: '2' });
    expect(source.meta.sheet).toBe('Produtos');
    await source.close();
  });

  it('pular abas gravadas em arquivo temporário não gera erro não tratado', async () => {
    // products.xlsx tem as abas antes do workbook.xml: o exceljs as copia para
    // temporários e apaga o da aba pulada enquanto o stream ainda abre.
    const errors: unknown[] = [];
    const onError = (error: unknown) => errors.push(error);
    process.on('uncaughtException', onError);
    try {
      for (let i = 0; i < 40; i++) {
        const source = await openSheet(fixture('products.xlsx'), { sheet: '2' });
        await source.close();
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      process.off('uncaughtException', onError);
    }
    expect(errors).toEqual([]);
  });

  it('aba inexistente lista as disponíveis', async () => {
    await expect(openSheet(fixture('products.xlsx'), { sheet: 'Estoque' })).rejects.toThrow(/aba "Estoque" não encontrada; abas disponíveis: "Instruções", "Produtos"/);
  });

  it('arquivo que não é XLSX', async () => {
    const path = join(tmp.path, 'fake.xlsx');
    writeFileSync(path, 'isto não é um zip');
    await expect(openSheet(path)).rejects.toThrow(UsageError);
  });

  it('converte tipos de célula do exceljs', () => {
    const date = new Date('2024-01-01');
    expect(toCellValue(undefined)).toBeNull();
    expect(toCellValue(date)).toBe(date);
    expect(toCellValue({ richText: [{ text: 'a' }, { text: 'b' }] })).toBe('ab');
    expect(toCellValue({ formula: 'A1', result: 3 })).toBe(3);
    expect(toCellValue({ formula: 'A1' })).toBeNull();
    expect(toCellValue({ error: '#REF!' })).toBeNull();
    expect(toCellValue({ text: 'link', hyperlink: 'http://x' })).toBe('link');
    expect(toCellValue({ text: { richText: [{ text: 'rich link' }] }, hyperlink: 'http://x' })).toBe('rich link');
    expect(toCellValue(10n)).toBe('10');
  });
});

describe('XLSX: acentos na fronteira entre chunks', () => {
  it.each([false, true])('não corrompe caracteres multibyte (sharedStrings=%s)', async (useSharedStrings) => {
    const { default: ExcelJS } = await import('exceljs');
    const path = join(tmp.path, `acentos-${useSharedStrings}.xlsx`);
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: path, useSharedStrings });
    const sheet = workbook.addWorksheet('Produtos');
    sheet.addRow(['SKU', 'Descrição']).commit();
    const text = (i: number) => `${i} ação coração pão ${'ã'.repeat(300 + (i % 7))}`;
    for (let i = 0; i < 1500; i++) sheet.addRow([`S${i}`, text(i)]).commit();
    sheet.commit();
    await workbook.commit();

    const source = await openSheet(path);
    const rows = await collect(source);
    expect(rows).toHaveLength(1500);
    const broken = rows.filter((r, i) => r.values['Descrição'] !== text(i));
    expect(broken).toEqual([]);
  });
});
