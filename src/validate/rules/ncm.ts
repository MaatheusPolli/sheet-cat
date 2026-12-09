import type { Rule } from './types';

export const ncmRule: Rule = (product, { invalidFields }) => {
  const ncm = product.ncm;
  if (ncm === undefined || invalidFields.has('ncm')) return [];
  if (/^\d{8}$/.test(ncm)) return [];
  const reason = /^\d+$/.test(ncm) ? `8 dígitos esperados, encontrados ${ncm.length}` : 'apenas dígitos são permitidos';
  return [{ field: 'ncm', code: 'invalid_ncm', severity: 'error', message: `"${ncm}" não é um NCM válido (${reason})` }];
};
