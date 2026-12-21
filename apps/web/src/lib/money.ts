/**
 * Money is stored as integer cents (see docs/ARCHITECTURE.md) to avoid
 * floating-point rounding errors. This formats cents for display in BRL.
 */
export function formatBRL(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new Error('amount must be an integer number of cents');
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100);
}
