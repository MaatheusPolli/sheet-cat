# Histórico de versões

## 0.5.0

Versão que reúne as alterações desenvolvidas após a base `0.1.0`.

| Versão de desenvolvimento | Alterações |
|---|---|
| `0.1.1` | Comandos de incremento SemVer, validação da versão na CI e identificação de builds locais e da CI. |
| `0.2.0` | Comparação por SKU, validação da contagem de colunas CSV, respostas estruturadas em `validate --json`, lint na CI, benchmarks repetíveis e tarball com as dependências do ExcelJS resolvidas pelo lockfile. |
| `0.2.1` | Correções de contagem de linhas CRLF em CSV e de fechamento de streams. Testes de regressão, concorrência e verificação de versão. |
| `0.3.0` | Exportação e leitura de catálogos NDJSON e JSON Lines na comparação. |
| `0.4.0` | Opção `compare --details` com valores anteriores e atuais. |
| `0.5.0` | Filtro `compare --fields`, índice SQLite temporário com `--disk` e emissão incremental do resultado. |

A versão de distribuição é a mesma no manifesto e no lockfile. O executável inclui o identificador do build em `sheet-cat --version`. A tag `v0.5.0` identifica a versão no Git.
