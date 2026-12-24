import { describe, expect, it } from 'vitest';
import { formatDateBR } from './cashFlow';

describe('formatDateBR', () => {
  it('converte AAAA-MM-DD para DD/MM/AAAA', () => {
    expect(formatDateBR('2027-01-31')).toBe('31/01/2027');
    expect(formatDateBR('2026-12-05')).toBe('05/12/2026');
  });
});
