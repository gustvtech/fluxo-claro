import { describe, expect, it } from 'vitest';
import { PostgresAccountsRepository } from './postgres-accounts.repository';
import type { AccountEntry } from './accounts.types';

interface RecordedQuery {
  text: string;
  params?: unknown[];
}

function fakePool(...results: unknown[][]) {
  const queries: RecordedQuery[] = [];
  return {
    queries,
    query: (text: string, params?: unknown[]) => {
      queries.push({ text, params });
      return Promise.resolve({ rows: results.shift() ?? [] });
    },
  };
}

const entry: AccountEntry = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'payable',
  description: 'Aluguel do ponto',
  counterparty: 'Imobiliária Exemplo',
  category: 'Estrutura',
  amountCents: 150_000,
  dueDate: '2999-01-10',
  settlements: [],
  createdAt: '2026-12-25T12:00:00.000Z',
  updatedAt: '2026-12-25T12:00:00.000Z',
};

describe('PostgresAccountsRepository', () => {
  it('insere com SQL parametrizado, valores em centavos', async () => {
    const pool = fakePool();
    const repo = new PostgresAccountsRepository(pool as never);
    await repo.insert(entry);
    expect(pool.queries).toHaveLength(1);
    expect(pool.queries[0].text).toContain('INSERT INTO account_entries');
    expect(pool.queries[0].params).toEqual([
      entry.id,
      'payable',
      'Aluguel do ponto',
      'Imobiliária Exemplo',
      'Estrutura',
      150_000,
      '2999-01-10',
      entry.createdAt,
      entry.updatedAt,
    ]);
  });

  it('mapeia linhas do banco (BIGINT string) e agrupa as baixas', async () => {
    const pool = fakePool([
      {
        id: entry.id,
        kind: 'payable',
        description: entry.description,
        counterparty: entry.counterparty,
        category: entry.category,
        amount_cents: '150000',
        due_date: '2999-01-10',
        created_at: new Date(entry.createdAt),
        updated_at: entry.updatedAt,
      },
    ], [
      {
        id: '22222222-2222-4222-8222-222222222222',
        entry_id: entry.id,
        amount_cents: '50000',
        paid_at: '2026-12-25T13:00:00.000Z',
        recorded_by: 'maria',
      },
    ]);
    const repo = new PostgresAccountsRepository(pool as never);
    const found = await repo.findById(entry.id);
    expect(pool.queries[0].text).toContain('FROM account_entries');
    expect(pool.queries[1].text).toContain('FROM settlements');
    expect(pool.queries[1].params).toEqual([entry.id]);
    expect(pool.queries[0].params).toEqual([entry.id]);
    expect(found).toEqual({
      ...entry,
      settlements: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          amountCents: 50_000,
          paidAt: '2026-12-25T13:00:00.000Z',
          recordedBy: 'maria',
        },
      ],
    });
  });

  it('retorna null quando a conta não existe', async () => {
    const repo = new PostgresAccountsRepository(fakePool() as never);
    await expect(repo.findById(entry.id)).resolves.toBeNull();
  });

  it('registra baixa e atualiza updated_at da conta', async () => {
    const pool = fakePool();
    const repo = new PostgresAccountsRepository(pool as never);
    await repo.addSettlement(
      entry.id,
      {
        id: '22222222-2222-4222-8222-222222222222',
        amountCents: 50_000,
        paidAt: '2026-12-25T13:00:00.000Z',
        recordedBy: 'maria',
      },
      '2026-12-25T13:00:01.000Z',
    );
    expect(pool.queries[0].text).toContain('INSERT INTO settlements');
    expect(pool.queries[0].params).toEqual([
      '22222222-2222-4222-8222-222222222222',
      entry.id,
      50_000,
      '2026-12-25T13:00:00.000Z',
      'maria',
    ]);
    expect(pool.queries[1].text).toContain('UPDATE account_entries');
    expect(pool.queries[1].params).toEqual([
      entry.id,
      '2026-12-25T13:00:01.000Z',
    ]);
  });
});
