import type { Pool } from 'pg';
import type { AccountsRepository } from './accounts.repository';
import type { AccountEntry, EntryKind, Settlement } from './accounts.types';

interface SettlementRow {
  id: string;
  entry_id: string;
  /** BIGINT volta do pg como string; convertemos para number (centavos). */
  amount_cents: string;
  paid_at: Date | string;
  recorded_by: string;
}

interface EntryRow {
  id: string;
  kind: EntryKind;
  description: string;
  counterparty: string;
  category: string;
  amount_cents: string;
  due_date: string;
  created_at: Date | string;
  updated_at: Date | string;
}

const SELECT_ENTRIES = `
  SELECT id, kind, description, counterparty, category, amount_cents,
         to_char(due_date, 'YYYY-MM-DD') AS due_date, created_at, updated_at
    FROM account_entries
`;

function toIso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toEntry(row: EntryRow, settlements: Settlement[]): AccountEntry {
  return {
    id: row.id,
    kind: row.kind,
    description: row.description,
    counterparty: row.counterparty,
    category: row.category,
    amountCents: Number(row.amount_cents),
    dueDate: row.due_date,
    settlements,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/** Persistência PostgreSQL das contas; SQL parametrizado, sem ORM. */
export class PostgresAccountsRepository implements AccountsRepository {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async insert(entry: AccountEntry): Promise<void> {
    await this.pool.query(
      `INSERT INTO account_entries
         (id, kind, description, counterparty, category, amount_cents,
          due_date, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        entry.id,
        entry.kind,
        entry.description,
        entry.counterparty,
        entry.category,
        entry.amountCents,
        entry.dueDate,
        entry.createdAt,
        entry.updatedAt,
      ],
    );
  }

  async findById(id: string): Promise<AccountEntry | null> {
    const entries = await this.fetchEntries('WHERE id = $1', [id]);
    return entries[0] ?? null;
  }

  async listAll(): Promise<AccountEntry[]> {
    return this.fetchEntries('', []);
  }

  /** Contas + baixas em duas consultas parametrizadas, agrupadas em memória. */
  private async fetchEntries(
    where: string,
    params: unknown[],
  ): Promise<AccountEntry[]> {
    const { rows } = await this.pool.query<EntryRow>(
      `${SELECT_ENTRIES} ${where} ORDER BY due_date, created_at`,
      params,
    );
    if (rows.length === 0) return [];
    const placeholders = rows.map((_, i) => `$${i + 1}`).join(', ');
    const { rows: settlementRows } = await this.pool.query<SettlementRow>(
      `SELECT id, entry_id, amount_cents, paid_at, recorded_by
         FROM settlements
        WHERE entry_id IN (${placeholders})
        ORDER BY paid_at, created_at`,
      rows.map((row) => row.id),
    );
    const byEntry = new Map<string, Settlement[]>();
    for (const row of settlementRows) {
      const list = byEntry.get(row.entry_id) ?? [];
      list.push({
        id: row.id,
        amountCents: Number(row.amount_cents),
        paidAt: toIso(row.paid_at),
        recordedBy: row.recorded_by,
      });
      byEntry.set(row.entry_id, list);
    }
    return rows.map((row) => toEntry(row, byEntry.get(row.id) ?? []));
  }

  async update(entry: AccountEntry): Promise<void> {
    await this.pool.query(
      `UPDATE account_entries
          SET description = $2, counterparty = $3, category = $4,
              amount_cents = $5, due_date = $6, updated_at = $7
        WHERE id = $1`,
      [
        entry.id,
        entry.description,
        entry.counterparty,
        entry.category,
        entry.amountCents,
        entry.dueDate,
        entry.updatedAt,
      ],
    );
  }

  async delete(id: string): Promise<void> {
    await this.pool.query('DELETE FROM account_entries WHERE id = $1', [id]);
  }

  async addSettlement(
    entryId: string,
    settlement: Settlement,
    updatedAt: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO settlements (id, entry_id, amount_cents, paid_at, recorded_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        settlement.id,
        entryId,
        settlement.amountCents,
        settlement.paidAt,
        settlement.recordedBy,
      ],
    );
    await this.pool.query(
      'UPDATE account_entries SET updated_at = $2 WHERE id = $1',
      [entryId, updatedAt],
    );
  }
}
