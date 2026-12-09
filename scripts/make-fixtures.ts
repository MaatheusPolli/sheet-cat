/**
 * Gera as planilhas de exemplo usadas nos testes (tests/fixtures).
 * Rode com: npx tsx scripts/make-fixtures.ts
 */
import ExcelJS from 'exceljs';
import iconv from 'iconv-lite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ean13CheckDigit } from '../src/validate/rules/ean';

const dir = join(import.meta.dirname, '..', 'tests', 'fixtures');
mkdirSync(dir, { recursive: true });

export const ean = (base12: string) => base12 + ean13CheckDigit(base12);

// Planilha limpa: UTF-8, vírgula, cabeçalhos "canônicos" do perfil genérico.
const clean = [
  ['SKU', 'SKU Pai', 'Nome', 'Descrição', 'Marca', 'Categoria', 'Preço', 'Preço de Lista', 'Estoque', 'EAN', 'NCM', 'Peso', 'Altura', 'Largura', 'Comprimento', 'Ativo', 'Cor', 'Tamanho', 'Imagens'],
  ['CAM-001-P', 'CAM-001', 'Camiseta Básica', 'Camiseta 100% algodão', 'Malha & Cia', 'Roupas > Camisetas', '49.90', '69.90', '10', ean('789100010010'), '61091000', '0.2', '2', '30', '40', 'true', 'Azul', 'P', 'https://cdn.exemplo.com/cam-001-azul.jpg|https://cdn.exemplo.com/cam-001-costas.jpg'],
  ['CAM-001-M', 'CAM-001', 'Camiseta Básica', 'Camiseta 100% algodão', 'Malha & Cia', 'Roupas > Camisetas', '49.90', '69.90', '8', ean('789100010011'), '61091000', '0.22', '2', '32', '42', 'true', 'Azul', 'M', 'https://cdn.exemplo.com/cam-001-azul.jpg'],
  ['CAN-010', '', 'Caneca Esmaltada 350ml', 'Caneca de ágata', 'Casa Boa', 'Casa > Cozinha', '35.00', '', '42', ean('789100010020'), '73239900', '0.35', '10', '9', '9', 'true', '', '', ''],
];
const toCsv = (rows: string[][], sep: string) =>
  rows.map((r) => r.map((v) => (/["\n;,]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(sep)).join('\r\n') + '\r\n';
writeFileSync(join(dir, 'clean.csv'), toCsv(clean, ','));

// Planilha suja: Windows-1252, ponto e vírgula, formatos brasileiros e erros de propósito.
const dirty = [
  ['Cód. Produto', 'SKU Pai', 'Nome do Produto', 'Marca', 'Categoria', 'Preço Venda', 'Preço De', 'Qtde', 'Código de Barras', 'NCM', 'Peso', 'Altura', 'Largura', 'Comprimento', 'Situação', 'Cor', 'Tamanho', 'Descrição'],
  // 2: válida, com máscara no NCM e peso em gramas
  ['  TEN-100-38 ', 'TEN-100', 'Tênis  Corrida   Pro', 'Veloz', 'Calçados > Tênis', 'R$ 1.299,90', 'R$ 1.499,90', '3', ean('789100020038'), '6404.11.00', '850g', '12', '20', '32', 'sim', 'Preto', '38', 'Tênis leve; ideal para corrida'],
  // 3: válida
  ['TEN-100-39', 'TEN-100', 'Tênis Corrida Pro', 'Veloz', 'Calçados > Tênis', '1.299,90', '1.499,90', '0', ean('789100020039'), '64041100', '0,86 kg', '12', '20', '32', 'S', 'Preto', '39', '"Tênis leve"\ncom amortecimento'],
  // 4: EAN curto
  ['TEN-100-40', 'TEN-100', 'Tênis Corrida Pro', 'Veloz', 'Calçados > Tênis', '1.299,90', '', '2', '789100', '64041100', '0,9', '12', '20', '32', 'sim', 'Preto', '40', ''],
  // 5: dígito verificador errado + NCM curto
  ['BOL-200', '', 'Bola de Futebol', 'Gol', 'Esportes', '89,9', '', '15', '7891000300401', '9506.62', '0,45', '22', '22', '22', '1', '', '', ''],
  [],
  // 7: preço negativo e booleano inválido
  ['GAR-300', '', 'Garrafa Térmica 1L', 'Gelado', 'Casa > Cozinha', '-10,00', '', '7', ean('789100040050'), '96170010', '0,5', '30', '9', '9', 'talvez', '', '', ''],
  // 8: preço inválido e nome vazio
  ['MOC-400', '', '', 'Trilha', 'Esportes', 'dez reais', '', '4', '', '42029200', '1,2 kg', '50', '30', '20', 'não', '', '', ''],
  // 9: SKU vazio
  ['', '', 'Produto sem código', 'X', 'Diversos', '10,00', '', '1', '', '12345678', '0,1', '1', '1', '1', 'sim', '', '', ''],
  // 10: EAN em notação científica (o Excel "comeu" os dígitos)
  ['LUV-500', '', 'Luva de Goleiro', 'Gol', 'Esportes', '120,00', '', '9', '7,89100E+12', '61169900', '0,3', '5', '15', '25', 'sim', '', '', ''],
  // 11: preço de lista menor que o de venda (aviso, linha aceita)
  ['MEI-600', '', 'Meia Esportiva', 'Veloz', 'Roupas > Meias', '19,90', '15,00', '100', ean('789100060010'), '61159500', '50 g', '1', '10', '20', 'sim', 'Branco', 'Único', ''],
  // 12: SKU duplicado (primeira ocorrência na linha 5)
  ['BOL-200', '', 'Bola de Futebol (dup)', 'Gol', 'Esportes', '89,90', '', '5', '', '95066200', 'abc', '22', '22', '22', 'sim', '', '', ''],
];
writeFileSync(join(dir, 'dirty.csv'), iconv.encode(toCsv(dirty, ';'), 'windows-1252'));

// Cabeçalhos "torturados" para o auto-map; UTF-8 com BOM e tabulação.
const accented = [
  ['Cod.Prod', 'Descrição do Item', 'PREÇO VENDA', 'Preço Promocional', 'Qtd. Estoque', 'Cód. Barras', 'Classif. Fiscal', 'Peso (kg)', 'Fabricante', 'Observação Interna'],
  ['AÇÚ-01', 'Açúcar Orgânico 1kg', '12,50', '10,90', '30', ean('789100070010'), '17019900', '1', 'Doçura', 'não publicar'],
  ['CAF-02', 'Café Especial Torra Média', '39,90', '', '12', ean('789100070020'), '09012100', '0,5', 'Grão Nobre', ''],
];
writeFileSync(join(dir, 'accented.tsv'), '﻿' + accented.map((r) => r.join('\t')).join('\n') + '\n');

async function xlsx(): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const info = workbook.addWorksheet('Instruções');
  info.addRow(['Esta aba não contém produtos']);
  const sheet = workbook.addWorksheet('Produtos');
  sheet.addRow([]); // linha em branco antes do cabeçalho
  sheet.addRow(['SKU', 'Nome', 'Preço', 'Estoque', 'EAN', 'NCM', 'Peso', 'Ativo', 'Marca']);
  sheet.addRow(['XL-001', { richText: [{ text: 'Mochila ' }, { text: 'Urbana', font: { bold: true } }] }, 199.9, 5, ean('789100080010'), '42029200', 1.234, true, 'Trilha']);
  sheet.addRow(['XL-002', 'Squeeze 750ml', { formula: '10*2.5', result: 25 }, 40, Number(ean('789100080020')), 39241000, 0.15, 'sim', 'Gelado']);
  sheet.addRow(['XL-003', 'Boné Aba Curva', 59.9, 0, '789100', '65050000', 0.1, 0, { text: 'Veloz', hyperlink: 'https://exemplo.com' }]);
  sheet.addRow([]);
  sheet.addRow(['XL-004', 'Viseira', -5, 3, null, '65050000', 0.08, 'não', 'Veloz']);
  await workbook.xlsx.writeFile(join(dir, 'products.xlsx'));
}

await xlsx();
console.log(`fixtures gerados em ${dir}`);
