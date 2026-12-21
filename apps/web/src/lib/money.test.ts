import { describe, expect, it } from 'vitest';
import { formatBRL } from './money';

const normalize = (value: string) => value.replace(/\u00a0/g, ' ');

describe('formatBRL', () => {
  it('formats integer cents as Brazilian real', () => {
    expect(normalize(formatBRL(0))).toBe('R$ 0,00');
    expect(normalize(formatBRL(123456))).toBe('R$ 1.234,56');
    expect(normalize(formatBRL(-5000))).toBe('-R$ 50,00');
  });

  it('rejects fractional cents', () => {
    expect(() => formatBRL(10.5)).toThrow('integer number of cents');
  });
});
