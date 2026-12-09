const intFormat = new Intl.NumberFormat('pt-BR');

export const formatInt = (n: number): string => intFormat.format(n);

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1).replace('.', ',')}s`;
}

export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatInt(n)} ${n === 1 ? singular : pluralForm}`;
}
