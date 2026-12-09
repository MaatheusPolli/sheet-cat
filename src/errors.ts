/** Erro de uso da CLI (argumento inválido, arquivo inexistente...). Exit code 2. */
export class UsageError extends Error {
  override name = 'UsageError';
}
