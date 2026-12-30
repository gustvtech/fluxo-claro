import { describe, expect, it } from 'vitest';
import { MIGRATIONS, runMigrations } from './migrations';

function fakePool(appliedIds: string[]) {
  const queries: string[] = [];
  const client = {
    query: (text: string) => {
      queries.push(text);
      if (text.startsWith('SELECT id FROM schema_migrations')) {
        return Promise.resolve({ rows: appliedIds.map((id) => ({ id })) });
      }
      return Promise.resolve({ rows: [] });
    },
    release: () => undefined,
  };
  return {
    queries,
    pool: { connect: () => Promise.resolve(client) },
  };
}

describe('runMigrations', () => {
  it('aplica migrations pendentes numa transação e registra cada uma', async () => {
    const { pool, queries } = fakePool([]);
    const ran = await runMigrations(pool as never);
    expect(ran).toEqual(MIGRATIONS.map((m) => m.id));
    expect(queries[0]).toBe('BEGIN');
    expect(queries.at(-1)).toBe('COMMIT');
    expect(queries.some((q) => q.includes('CREATE TABLE account_entries'))).toBe(
      true,
    );
    expect(queries.some((q) => q.includes('ON DELETE RESTRICT'))).toBe(true);
    expect(
      queries.some((q) => q.includes('ADD COLUMN company_id')),
    ).toBe(true);
    expect(
      queries.filter((q) => q.startsWith('INSERT INTO schema_migrations')),
    ).toHaveLength(MIGRATIONS.length);
  });

  it('é idempotente: não reaplica migration já registrada', async () => {
    const { pool, queries } = fakePool(MIGRATIONS.map((m) => m.id));
    const ran = await runMigrations(pool as never);
    expect(ran).toEqual([]);
    expect(queries.some((q) => q.includes('CREATE TABLE account_entries'))).toBe(
      false,
    );
    expect(queries.at(-1)).toBe('COMMIT');
  });
});
