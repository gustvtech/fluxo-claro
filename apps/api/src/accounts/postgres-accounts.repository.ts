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
  company_id: string;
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
  SELECT id, company_id, kind, description, counterparty, category,
         amount_cents, to_char(due_date, 'YYYY-MM-DD') AS due_date,
         created_at, updated_at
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
    companyId: row.company_id,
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
         (id, company_id, kind, description, counterparty, category,
          amount_cents, due_date, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        entry.id,
        entry.companyId,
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

  async findById(
    companyId: string,
    id: string,
  ): Promise<AccountEntry | null> {
    const entries = await this.fetchEntries(
      'WHERE company_id = $1 AND id = $2',
      [companyId, id],
    );
    return entries[0] ?? null;
  }

  async listByCompany(companyId: string): Promise<AccountEntry[]> {
    return this.fetchEntries('WHERE company_id = $1', [companyId]);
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
          SET description = $3, counterparty = $4, category = $5,
              amount_cents = $6, due_date = $7, updated_at = $8
        WHERE id = $1 AND company_id = $2`,
      [
        entry.id,
        entry.companyId,
        entry.description,
        entry.counterparty,
        entry.category,
        entry.amountCents,
        entry.dueDate,
        entry.updatedAt,
      ],
    );
  }

  async delete(companyId: string, id: string): Promise<void> {
    await this.pool.query(
      'DELETE FROM account_entries WHERE id = $1 AND company_id = $2',
      [id, companyId],
    );
  }

  async addSettlement(
    companyId: string,
    entryId: string,
    settlement: Settlement,
    updatedAt: string,
  ): Promise<boolean> {
    // Primeiro confirma o dono atualizando a conta: se ela não é da
    // empresa, nenhuma baixa é registrada.
    const updated = await this.pool.query(
      `UPDATE account_entries SET updated_at = $3
        WHERE id = $1 AND company_id = $2`,
      [entryId, companyId, updatedAt],
    );
    if (updated.rowCount === 0) return false;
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
    return true;
  }
}
