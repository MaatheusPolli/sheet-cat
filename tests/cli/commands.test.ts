import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { fixture, run, scriptedPrompter, tempDir } from '../helpers';

const tmp = tempDir();
afterAll(tmp.cleanup);
const path = (name: string) => join(tmp.path, name);

describe('novos fluxos de validação e comparação', () => {
  it('compare --fields limita os campos alterados e mantém adições e remoções por SKU', async () => {
    const before = path('fields-before.json');
    const after = path('fields-after.json');
    writeFileSync(before, JSON.stringify([{ sku: 'A', price: 10, name: 'Antes' }, { sku: 'B' }]));
    writeFileSync(after, JSON.stringify([{ sku: 'A', price: 10, name: 'Depois', stock: 0 }, { sku: 'C' }]));
    const reports = await Promise.all([
      run(['compare', before, after, '--fields', ' price , price ', '--json']),
      run(['compare', before, after, '--fields', 'stock', '--details', '--json']),
    ]);
    expect(JSON.parse(reports[0].stdout)).toEqual({ added: ['C'], removed: ['B'], changed: [], unchanged: 1 });
    expect(JSON.parse(reports[1].stdout).changed).toEqual([
      { sku: 'A', fields: ['stock'], changes: [{ field: 'stock', before: null, after: 0 }] },
    ]);
    const bad = await run(['compare', before, after, '--fields', 'price,unknown']);
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain('campo "unknown" não existe');
  });

  it('compare --disk devolve a mesma comparação paginada e ordenada do modo em memória', async () => {
    const before = path('disk-before.ndjson');
    const after = path('disk-after.ndjson');
    const skus = ['😀', '\uE000', 'A\0Z', ...Array.from({ length: 70 }, (_, index) => `SKU-${index}`)];
    const removed = skus.map((sku) => `-${sku}`);
    const added = skus.map((sku) => `+${sku}`);
    const lines = (ids: string[], price: number) => ids.map((sku) => JSON.stringify({ sku, price })).join('\n');
    writeFileSync(before, lines([...skus, ...removed], 10) + '\n{"sku":"igual"}\n');
    writeFileSync(after, lines([...added, ...skus.toReversed()], 20) + '\n{"sku":"igual"}\n');
    const args = ['compare', before, after, '--fields', 'price', '--details', '--json', '--fail-on-diff'];
    const memory = await run(args);
    const disk = await run([...args, '--disk']);
    expect(memory.code).toBe(1);
    expect(disk.code).toBe(1);
    expect(disk.stdout).toBe(memory.stdout);
    expect(JSON.parse(disk.stdout)).toMatchObject({
      added: added.toSorted(),
      removed: removed.toSorted(),
      unchanged: 1,
    });
  });

  it.each(['anterior', 'atual'])('compare --disk rejeita SKUs duplicados no catálogo %s', async (side) => {
    const good = path('disk-good.ndjson');
    const bad = path('disk-duplicate.ndjson');
    writeFileSync(good, '{"sku":"A"}\n');
    writeFileSync(bad, '{"sku":"A"}\n{"sku":"A"}\n');
    const inputs = side === 'anterior' ? [bad, good] : [good, bad];
    const result = await run(['compare', ...inputs, '--disk', '--json']);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(`SKU duplicado em catálogo ${side}`);
  });

  it('compare --details preserva tipos e distingue campos ausentes de valores vazios', async () => {
    const before = path('details-before.ndjson');
    const after = path('details-after.json');
    writeFileSync(before, JSON.stringify({
      sku: 'A', description: '', price: 10, active: true, images: ['um.jpg'],
    }));
    writeFileSync(after, JSON.stringify([{
      sku: 'A', price: 0, stock: 0, active: false, images: ['dois.jpg'],
    }]));

    const result = await run(['compare', before, after, '--details', '--json', '--fail-on-diff']);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({
      added: [], removed: [], unchanged: 0,
      changed: [{
        sku: 'A',
        fields: ['description', 'price', 'stock', 'active', 'images'],
        changes: [
          { field: 'description', before: '', after: null },
          { field: 'price', before: 10, after: 0 },
          { field: 'stock', before: null, after: 0 },
          { field: 'active', before: true, after: false },
          { field: 'images', before: ['um.jpg'], after: ['dois.jpg'] },
        ],
      }],
    });

    const text = await run(['compare', before, after, '--details']);
    expect(text.code).toBe(0);
    expect(text.stdout).toContain('description: "" → (ausente)');
    expect(text.stdout).toContain('stock: (ausente) → 0');
    expect(text.stdout).toContain('active: true → false');
  });

  it('exporta NDJSON e compara o catálogo com o JSON equivalente', async () => {
    const json = path('catalogo-array.json');
    const ndjson = path('catalogo-linhas.jsonl');
    expect((await run(['convert', fixture('clean.csv'), '--out', json, '--group-by', '-q'])).code).toBe(0);
    expect((await run(['convert', fixture('clean.csv'), '--out', ndjson, '--group-by', '-q'])).code).toBe(0);
    const lines = readFileSync(ndjson, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toEqual(JSON.parse(readFileSync(json, 'utf8')));
    const result = await run(['compare', json, ndjson, '--json', '--fail-on-diff']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ added: [], removed: [], changed: [], unchanged: 3 });
  });

  it('lê registros NDJSON longos, BOM, CRLF e a última linha sem quebra', async () => {
    const input = path('longo.ndjson');
    const description = 'ação'.repeat(30_000);
    writeFileSync(input, `\uFEFF${JSON.stringify({ sku: 'A', description })}\r\n\r\n{"sku":"B"}`);
    const result = await run(['compare', input, input, '--json', '--fail-on-diff']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ added: [], removed: [], changed: [], unchanged: 2 });
  });

  it('identifica a linha inválida do NDJSON pelo número físico', async () => {
    const valid = path('compare-empty.ndjson');
    const invalid = path('compare-line-error.ndjson');
    writeFileSync(valid, '');
    writeFileSync(invalid, '{"sku":"A"}\n\n{"sku":"B","stock":"4"}\n');
    const result = await run(['compare', valid, invalid]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('na linha 3');
    expect(result.stdout).toBe('');
  });

  it('compare aceita BOM, considera a ordem das imagens e ordena os SKUs no resultado', async () => {
    const before = path('compare-bom.json');
    const after = path('compare-ordered.json');
    writeFileSync(before, '\uFEFF' + JSON.stringify([{ sku: 'A', images: ['a', 'b'] }]));
    writeFileSync(after, JSON.stringify([{ sku: 'Z' }, { sku: 'A', images: ['b', 'a'] }, { sku: 'B' }]));
    const result = await run(['compare', before, after, '--json']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      added: ['B', 'Z'], removed: [], changed: [{ sku: 'A', fields: ['images'] }], unchanged: 0,
    });
  });

  it.each(['{', '[{"sku":"A","price":"10"}]', '[{"sku":"P","variations":[]}]'])(
    'compare retorna erro de uso para entrada inválida (%s)',
    async (data) => {
      const invalid = path('compare-invalid.json');
      const valid = path('compare-empty.json');
      writeFileSync(valid, '[]');
      writeFileSync(invalid, data);
      const result = await run(['compare', valid, invalid, '--json']);
      expect(result.code).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('compare-invalid.json');
    },
  );

  it('validate --json representa colunas obrigatórias ausentes e grava o relatório', async () => {
    const input = path('missing.csv');
    const report = path('missing.json');
    writeFileSync(input, 'sku,nome\nA,Produto\n');
    const result = await run(['validate', input, '--json', '--report', report]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false, rows: 0, errors: 1, missingColumns: ['price'], byCode: { missing_column: 1 },
    });
    expect(JSON.parse(readFileSync(report, 'utf8'))).toMatchObject([{ linha: 1, campo: 'price', codigo: 'missing_column' }]);
  });

  it('validate --json retorna JSON também quando não consegue abrir a entrada', async () => {
    const result = await run(['validate', path('inexistente.csv'), '--json']);
    expect(result.code).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, error: expect.stringContaining('não encontrado') });
  });

  it('--check-columns rejeita linhas curtas e longas com o número físico da linha', async () => {
    const input = path('irregular.csv');
    const report = path('irregular.json');
    writeFileSync(input, 'SKU,Nome,Preço\nA,"Produto\nmultilinha",10\n\nB,Produto\nC,Produto,15,extra\n');
    const result = await run(['validate', input, '--json', '--check-columns', '--report', report]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ rows: 3, valid: 1, rejected: 2, byCode: { column_count: 2 } });
    expect(JSON.parse(readFileSync(report, 'utf8'))).toMatchObject([
      { linha: 5, campos_esperados: 3, campos_encontrados: 2 },
      { linha: 6, campos_esperados: 3, campos_encontrados: 4 },
    ]);
    expect(JSON.parse((await run(['convert', input, '-q'])).stdout)).toHaveLength(2);
    expect(JSON.parse((await run(['convert', input, '-q', '--check-columns'])).stdout)).toHaveLength(1);
  });

  it('compare usa SKU, herda dados agrupados e só falha por diferença quando solicitado', async () => {
    const before = path('before.json');
    const after = path('after.json');
    writeFileSync(before, JSON.stringify([
      { sku: 'P', name: 'Pai', variations: [{ sku: 'A', price: 10, images: ['a'] }] },
      { sku: 'B' }, { sku: 'D' },
    ]));
    writeFileSync(after, JSON.stringify([
      { sku: 'D' }, { sku: 'C' }, { sku: 'A', parent_sku: 'P', name: 'Pai', images: ['a'], price: 11 },
    ]));
    const expected = { added: ['C'], removed: ['B'], changed: [{ sku: 'A', fields: ['price'] }], unchanged: 1 };
    const result = await run(['compare', before, after, '--json', '--fail-on-diff']);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual(expected);
    const text = await run(['compare', before, after]);
    expect(text.code).toBe(0);
    expect(text.stdout).toContain('~ "A" (price)');
    expect((await run(['compare', after, after, '--fail-on-diff'])).code).toBe(0);
  });

  it('compare rejeita SKU duplicado e formatos fora do modelo canônico', async () => {
    const before = path('dup.json');
    const after = path('format.json');
    writeFileSync(before, JSON.stringify([{ sku: 'A' }, { sku: 'A' }]));
    writeFileSync(after, JSON.stringify([{ RefId: 'A' }]));
    expect((await run(['compare', before, before])).stderr).toContain('SKU duplicado');
    expect((await run(['compare', after, after])).stderr).toContain('catálogo canônico inválido');
  });
});

describe('convert', () => {
  it('preserva catálogo e relatório existentes quando o parsing falha após registros válidos', async () => {
    const directory = tempDir();
    try {
      const input = join(directory.path, 'input.csv');
      const output = join(directory.path, 'output.json');
      const report = join(directory.path, 'report.csv');
      const rows = Array.from({ length: 2_000 }, (_, index) => `S${index},${'nome'.repeat(20)},1`);
      writeFileSync(input, ['SKU,Nome,Preço', ...rows, 'BAD,"aspas sem fechamento'].join('\n'));
      writeFileSync(output, 'catálogo anterior');
      writeFileSync(report, 'relatório anterior');
      const result = await run(['convert', input, '--out', output, '--report', report, '--force', '-q']);
      expect(result.code).toBe(2);
      expect(result.stderr).toMatch(/Quote Not Closed|CSV_QUOTE_NOT_CLOSED/i);
      expect(readFileSync(output, 'utf8')).toBe('catálogo anterior');
      expect(readFileSync(report, 'utf8')).toBe('relatório anterior');
      expect(readdirSync(directory.path).sort()).toEqual(['input.csv', 'output.json', 'report.csv']);
    } finally {
      directory.cleanup();
    }
  });

  it('imprime resumo legível no stderr e o catálogo no stdout', async () => {
    const { code, stdout, stderr } = await run(['convert', fixture('dirty.csv')]);
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toHaveLength(3);
    expect(stderr).toContain('lendo');
    expect(stderr).toContain('10 linhas processadas');
    expect(stderr).toContain('3 válidas · 7 rejeitadas · 1 aviso');
    expect(stderr).toContain('linha 5, coluna "Código de Barras": "789100" não é um EAN-13 válido (13 dígitos esperados, encontrados 6)');
    expect(stderr).toContain('Primeiros problemas (10 de 12)');
  });

  it('--dry-run não grava arquivo', async () => {
    const { code, stdout, stderr } = await run(['convert', fixture('clean.csv'), '--out', path('dry.json'), '--report', path('dry.csv'), '--dry-run']);
    expect(code).toBe(0);
    expect(stdout).toBe('');
    expect(stderr).toContain('dry-run: nenhum arquivo foi gravado');
    expect(existsSync(path('dry.json'))).toBe(false);
    expect(existsSync(path('dry.csv'))).toBe(false);
  });

  it('--strict retorna 1, não grava a saída, mas grava o relatório', async () => {
    const { code, stderr } = await run(['convert', fixture('dirty.csv'), '--out', path('strict.json'), '--report', path('strict.csv'), '--strict']);
    expect(code).toBe(1);
    expect(stderr).toContain('--strict: 11 erro(s) encontrados; a saída não foi gravada');
    expect(existsSync(path('strict.json'))).toBe(false);
    expect(readFileSync(path('strict.csv'), 'utf8')).toContain('duplicate_sku');
  });

  it('--strict com stdout: nada é impresso se houver erros', async () => {
    const { code, stdout } = await run(['convert', fixture('dirty.csv'), '--strict', '-q']);
    expect(code).toBe(1);
    expect(stdout).toBe('');
  });

  it('--strict sem erros grava normalmente (stdout bufferizado)', async () => {
    const { code, stdout } = await run(['convert', fixture('clean.csv'), '--strict', '-q', '--no-group-by']);
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toHaveLength(3);
  });

  it('não sobrescreve saída existente sem --force', async () => {
    writeFileSync(path('existe.json'), 'antigo');
    const denied = await run(['convert', fixture('clean.csv'), '--out', path('existe.json')]);
    expect(denied.code).toBe(2);
    expect(denied.stderr).toContain('já existe; use --force');
    expect(readFileSync(path('existe.json'), 'utf8')).toBe('antigo');

    const forced = await run(['convert', fixture('clean.csv'), '--out', path('existe.json'), '--force', '-q']);
    expect(forced.code).toBe(0);
    expect(JSON.parse(readFileSync(path('existe.json'), 'utf8'))).toHaveLength(3);
  });

  it('relatório existente também é protegido', async () => {
    writeFileSync(path('rel.csv'), 'x');
    const { code } = await run(['convert', fixture('clean.csv'), '--report', path('rel.csv')]);
    expect(code).toBe(2);
  });

  it('--out e --report iguais é erro de uso', async () => {
    const { code, stderr } = await run(['convert', fixture('clean.csv'), '--out', path('x.json'), '--report', path('x.json')]);
    expect(code).toBe(2);
    expect(stderr).toContain('mesmo arquivo');
  });

  it('preserva a planilha mesmo quando o comando usa --force', async () => {
    const input = path('preservar.csv');
    const contents = readFileSync(fixture('clean.csv'));
    writeFileSync(input, contents);
    expect((await run(['convert', input, '--out', input, '--force'])).code).toBe(2);
    expect((await run(['validate', input, '--report', input, '--force'])).code).toBe(2);
    expect(readFileSync(input)).toEqual(contents);
  });

  it('só uma conversão concorrente consegue publicar sem --force', async () => {
    const args = ['convert', fixture('clean.csv'), '--out', path('concorrente.json'), '-q'];
    const results = await Promise.all([run(args), run(args)]);
    expect(results.map(({ code }) => code).sort()).toEqual([0, 2]);
    expect(JSON.parse(readFileSync(path('concorrente.json'), 'utf8'))).toHaveLength(3);
  });

  it('resolve caminhos relativos ao cwd', async () => {
    writeFileSync(path('rel-input.csv'), readFileSync(fixture('clean.csv')));
    const { code, stderr } = await run(['convert', 'rel-input.csv', '--out', 'rel-out.json', '--report', 'rel-out.csv'], { cwd: tmp.path });
    expect(code).toBe(0);
    expect(stderr).toContain('→ rel-out.json (json, 3 entradas)');
    expect(stderr).toContain('→ rel-out.csv (0 problemas)');
    expect(existsSync(path('rel-out.json'))).toBe(true);
  });

  it('colunas obrigatórias ausentes: exit 1 com dica', async () => {
    writeFileSync(path('sem-preco.csv'), 'SKU,Nome\nA,a\n');
    const { code, stderr } = await run(['convert', path('sem-preco.csv')]);
    expect(code).toBe(1);
    expect(stderr).toContain('colunas obrigatórias não encontradas');
    expect(stderr).toContain('preço (price)');
    expect(stderr).toContain('--auto-map');
  });

  it('formato e campo de agrupamento inválidos', async () => {
    expect((await run(['convert', fixture('clean.csv'), '--format', 'xml'])).code).toBe(2);
    const bad = await run(['convert', fixture('clean.csv'), '--group-by', 'fornecedor']);
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain('campo "fornecedor" não existe');
  });

  it('--group-by com campo explícito', async () => {
    const { code, stdout } = await run(['convert', fixture('clean.csv'), '--group-by', 'brand', '-q']);
    expect(code).toBe(0);
    expect(JSON.parse(stdout).map((e: { sku: string }) => e.sku)).toEqual(['Malha & Cia', 'Casa Boa']);
  });

  it('delimitador inválido e "tab"', async () => {
    expect((await run(['convert', fixture('clean.csv'), '--delimiter', ';;'])).code).toBe(2);
    const tab = await run(['inspect', fixture('accented.tsv'), '--delimiter', 'tab', '--json']);
    expect(JSON.parse(tab.stdout).delimiter).toBe('\t');
  });

  it('perfil inexistente', async () => {
    const { code, stderr } = await run(['convert', fixture('clean.csv'), '--map', 'shopify']);
    expect(code).toBe(2);
    expect(stderr).toContain('perfil não encontrado: ');
  });

  it('--auto-map sem terminal e sem --yes é erro de uso', async () => {
    const { code, stderr } = await run(['convert', fixture('accented.tsv'), '--auto-map']);
    expect(code).toBe(2);
    expect(stderr).toContain('Mapeamento sugerido');
    expect(stderr).toContain('--yes');
  });

  it('--auto-map --yes aceita as sugestões', async () => {
    const { code, stdout } = await run(['convert', fixture('accented.tsv'), '--auto-map', '--yes', '-m', 'generic', '-q']);
    // "Descrição do Item" vira description e não há coluna de nome → coluna obrigatória ausente
    expect(code).toBe(1);
    expect(stdout).toBe('');
  });

  it('--auto-map interativo: confirma sugestões ambíguas', async () => {
    const prompter = scriptedPrompter({ select: ['name', 'list_price', 'stock'], confirm: [true] });
    const { code, stdout } = await run(['convert', fixture('accented.tsv'), '--auto-map', '-q'], { prompter });
    expect(prompter.asked).toEqual([
      'Coluna "Descrição do Item" corresponde a qual campo?',
      'Coluna "Preço Promocional" corresponde a qual campo?',
      'Coluna "Qtd. Estoque" corresponde a qual campo?',
      'Usar este mapeamento (9 colunas)?',
    ]);
    expect(code).toBe(0);
    const catalog = JSON.parse(stdout);
    expect(catalog[0]).toMatchObject({ sku: 'AÇÚ-01', name: 'Açúcar Orgânico 1kg', price: 12.5, stock: 30 });
  });

  it('--auto-map interativo: ignorar coluna e cancelar', async () => {
    const ignore = scriptedPrompter({ select: ['name', '__ignore__', 'stock'], confirm: [false] });
    const cancelled = await run(['convert', fixture('accented.tsv'), '--auto-map'], { prompter: ignore });
    expect(cancelled.code).toBe(2);
    expect(cancelled.stderr).toContain('mapeamento cancelado');
  });

  it('--auto-map interativo: Ctrl+C na seleção', async () => {
    const prompter = { select: async () => undefined, confirm: async () => true };
    const { code, stderr } = await run(['convert', fixture('accented.tsv'), '--auto-map'], { prompter });
    expect(code).toBe(2);
    expect(stderr).toContain('mapeamento cancelado');
  });

  it('--auto-map interativo: reatribuir um campo já usado libera a outra coluna', async () => {
    const prompter = scriptedPrompter({ select: ['description', 'price', 'stock'], confirm: [true] });
    const { code, stdout } = await run(['convert', fixture('accented.tsv'), '--auto-map', '-q', '-m', 'generic'], { prompter });
    // "Preço Promocional" tomou o price de "PREÇO VENDA"; sem nome → colunas obrigatórias ausentes
    expect(code).toBe(1);
    expect(stdout).toBe('');
  });

  it('cores respeitam FORCE_COLOR e NO_COLOR', async () => {
    const colored = await run(['convert', fixture('dirty.csv'), '--dry-run'], { env: { FORCE_COLOR: '1', NO_COLOR: undefined } });
    expect(colored.stderr).toContain('\u001B[');
    const plain = await run(['convert', fixture('dirty.csv'), '--dry-run']);
    expect(plain.stderr).not.toContain('\u001B[');
  });

  it('mostra progresso só em TTY', async () => {
    const lines = ['SKU,Nome,Preço', ...Array.from({ length: 2500 }, (_, i) => `S${i},Produto ${i},${i}`)];
    writeFileSync(path('progress.csv'), lines.join('\n'));
    const tty = await run(['convert', path('progress.csv'), '--dry-run'], { tty: true });
    expect(tty.stderr).toContain('linhas/s');
    const pipe = await run(['convert', path('progress.csv'), '--dry-run']);
    expect(pipe.stderr).not.toContain('linhas/s');
  });
});

describe('validate', () => {
  it('exit 1 quando há erros', async () => {
    const { code, stderr } = await run(['validate', fixture('dirty.csv'), '--report', path('val.csv')]);
    expect(code).toBe(1);
    expect(stderr).toContain('7 rejeitadas');
    expect(readFileSync(path('val.csv'), 'utf8').split('\n')[0]).toBe('linha,sku,campo,coluna,valor,severidade,codigo,motivo');
  });

  it('exit 0 para planilha limpa', async () => {
    const { code, stderr } = await run(['validate', fixture('clean.csv')]);
    expect(code).toBe(0);
    expect(stderr).toContain('✔ 3 linhas processadas');
  });

  it('--strict falha com avisos; --json imprime o resumo', async () => {
    writeFileSync(path('aviso.csv'), 'SKU,Nome,Preço,Preço de Lista\nA,a,20,10\n');
    expect((await run(['validate', path('aviso.csv')])).code).toBe(0);
    const strict = await run(['validate', path('aviso.csv'), '--strict', '--json']);
    expect(strict.code).toBe(1);
    expect(JSON.parse(strict.stdout)).toMatchObject({ ok: false, rows: 1, valid: 1, warnings: 1 });
  });

  it('--quiet só mostra o resumo em caso de falha', async () => {
    expect((await run(['validate', fixture('clean.csv'), '-q'])).stderr).toBe('');
    expect((await run(['validate', fixture('dirty.csv'), '-q'])).stderr).toContain('rejeitadas');
  });

  it('colunas obrigatórias ausentes', async () => {
    writeFileSync(path('so-sku.csv'), 'SKU\nA\n');
    expect((await run(['validate', path('so-sku.csv')])).code).toBe(1);
  });

  it('relatório existente sem --force', async () => {
    writeFileSync(path('val-existe.csv'), 'x');
    expect((await run(['validate', fixture('clean.csv'), '--report', path('val-existe.csv')])).code).toBe(2);
  });

  it('XLSX com perfil VTEX exige marca/categoria', async () => {
    const { code, stderr } = await run(['validate', fixture('products.xlsx'), '--sheet', 'Produtos', '--map', 'vtex']);
    expect(code).toBe(1);
    expect(stderr).toContain('categoria (category)');
  });
});

describe('inspect', () => {
  it('imprime colunas, mapeamento e amostra', async () => {
    const { code, stdout } = await run(['inspect', fixture('dirty.csv'), '-n', '2']);
    expect(code).toBe(0);
    expect(stdout).toContain('CSV · windows-1252 · delimitador ponto e vírgula (;)');
    expect(stdout).toContain('Colunas (18)');
    expect(stdout).toMatch(/Cód\. Produto\s+sku\s+TEN-100-38/);
    expect(stdout).toContain('Amostra (2 linhas)');
  });

  it('--json', async () => {
    const { stdout } = await run(['inspect', fixture('products.xlsx'), '--sheet', 'Produtos', '--json', '-n', '1']);
    const info = JSON.parse(stdout);
    expect(info).toMatchObject({ format: 'xlsx', sheet: 'Produtos', sheets: ['Instruções', 'Produtos'], profile: 'generic' });
    expect(info.columns[0]).toEqual({ index: 1, name: 'SKU', field: 'sku' });
    expect(info.sample).toEqual([
      { line: 3, values: { SKU: 'XL-001', Nome: 'Mochila Urbana', Preço: '199.9', Estoque: '5', EAN: '7891000800102', NCM: '42029200', Peso: '1.234', Ativo: 'true', Marca: 'Trilha' } },
    ]);
  });

  it('--auto-map mostra a confiança', async () => {
    const { stdout } = await run(['inspect', fixture('accented.tsv'), '--auto-map', '-n', '0']);
    expect(stdout).toMatch(/PREÇO VENDA\s+price 100%/);
    expect(stdout).not.toContain('Amostra');
  });

  it('abas múltiplas são listadas', async () => {
    const { stdout } = await run(['inspect', fixture('products.xlsx'), '--sheet', 'Produtos', '-n', '1']);
    expect(stdout).toContain('abas: Instruções, Produtos');
  });

  it('--rows inválido', async () => {
    expect((await run(['inspect', fixture('clean.csv'), '-n', 'dez'])).code).toBe(2);
  });
});

describe('init-profile', () => {
  it('gera perfil a partir da planilha (--yes) e o perfil funciona no convert', async () => {
    const { code, stderr } = await run(['init-profile', 'meu-perfil.yml', '--from', fixture('accented.tsv'), '--yes', '--base', 'tray'], { cwd: tmp.path });
    expect(code).toBe(0);
    expect(stderr).toContain('perfil "meu-perfil" gravado em meu-perfil.yml');
    const yaml = readFileSync(path('meu-perfil.yml'), 'utf8');
    expect(yaml).toContain('extends: tray');
    expect(yaml).toContain('output: tray');
    expect(yaml).toMatch(/sku:\n\s+- Cod\.Prod/);
    expect(yaml).toContain('# Outros campos disponíveis');

    writeFileSync(path('perfil-nome.yml'), yaml.replace('name: meu-perfil', 'name: ajustado').replace('required:\n  - sku\n  - name\n  - price\n  - ncm', 'required: [sku, price]'));
    const converted = await run(['validate', fixture('accented.tsv'), '--map', 'perfil-nome.yml'], { cwd: tmp.path });
    expect(converted.code).toBe(0);
  });

  it('gera template sem planilha, herdando de outro perfil por caminho', async () => {
    const { code } = await run(['init-profile', path('template.yml'), '--base', path('meu-perfil.yml'), '--name', 'modelo', '--format', 'csv']);
    expect(code).toBe(0);
    const yaml = readFileSync(path('template.yml'), 'utf8');
    expect(yaml).toContain('name: modelo');
    expect(yaml).toContain('extends: meu-perfil.yml');
    expect(yaml).toContain('output: csv');
    expect(yaml).toContain('#   sku: ["SKU"]');
  });

  it('não sobrescreve sem --force e valida extensão/formato', async () => {
    expect((await run(['init-profile', path('template.yml')])).code).toBe(2);
    expect((await run(['init-profile', path('perfil.txt')])).code).toBe(2);
    expect((await run(['init-profile', path('outro.yml'), '--format', 'xml'])).code).toBe(2);
  });

  it('interativo: pergunta sobre as colunas ambíguas', async () => {
    const prompter = scriptedPrompter({ select: ['name', 'price', 'stock'], confirm: [true] });
    const { code } = await run(['init-profile', path('interativo.yml'), '--from', fixture('accented.tsv')], { prompter });
    expect(code).toBe(0);
    expect(prompter.asked).toHaveLength(4);
    expect(readFileSync(path('interativo.yml'), 'utf8')).toMatch(/name:\n\s+- Descrição do Item/);
  });
});

describe('main', () => {
  it('--help documenta os subcomandos', async () => {
    const { code, stdout } = await run(['--help']);
    expect(code).toBe(0);
    for (const cmd of ['convert', 'validate', 'inspect', 'init-profile']) expect(stdout).toContain(cmd);
    expect(stdout).toContain('Exit codes: 0 sucesso · 1 erro de validação · 2 erro de uso');
  });

  it('--version', async () => {
    const { code, stdout } = await run(['--version']);
    expect(code).toBe(0);
    expect(stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('opção desconhecida e comando desconhecido retornam 2', async () => {
    expect((await run(['convert', fixture('clean.csv'), '--nope'])).code).toBe(2);
    expect((await run(['explode'])).code).toBe(2);
    expect((await run(['convert'])).code).toBe(2);
  });

  it('sem argumentos mostra a ajuda com exit 2', async () => {
    const { code, stderr } = await run([]);
    expect(code).toBe(2);
    expect(stderr).toContain('Uso: sheet-cat');
  });
});
