import type { Pool, PoolClient } from 'pg';

export interface Migration {
  id: string;
  sql: string;
}

/**
 * Migrations versionadas, aplicadas em ordem na subida da API quando há
 * `DATABASE_URL`. Cada uma roda uma única vez: o registro em
 * `schema_migrations` torna o runner idempotente. Valores monetários são
 * `BIGINT` em centavos; a FK de `settlements` usa `ON DELETE RESTRICT`
 * para o histórico de baixas nunca sumir junto com a conta.
 */
export const MIGRATIONS: Migration[] = [
  {
    id: '0001_account_entries',
    sql: `
      CREATE TABLE account_entries (
        id UUID PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('payable', 'receivable')),
        description TEXT NOT NULL,
        counterparty TEXT NOT NULL,
        category TEXT NOT NULL,
        amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
        due_date DATE NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX account_entries_due_date_idx
        ON account_entries (due_date);
      CREATE INDEX account_entries_kind_due_date_idx
        ON account_entries (kind, due_date);
      CREATE TABLE settlements (
        id UUID PRIMARY KEY,
        entry_id UUID NOT NULL
          REFERENCES account_entries (id) ON DELETE RESTRICT,
        amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
        paid_at TIMESTAMPTZ NOT NULL,
        recorded_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX settlements_entry_id_idx ON settlements (entry_id);
    `,
  },
  {
    // Multi-tenant: empresa (tenant), usuários com papel e categorias por
    // empresa. O e-mail é único sem diferenciar maiúsculas; categorias não
    // se repetem dentro da empresa para o mesmo tipo. As contas ganham
    // company_id na migration 0004; category_id fica para a etapa seguinte.
    id: '0002_companies_users_categories',
    sql: `
      CREATE TABLE companies (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE TABLE users (
        id UUID PRIMARY KEY,
        company_id UUID NOT NULL
          REFERENCES companies (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('owner')),
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));
      CREATE INDEX users_company_id_idx ON users (company_id);
      CREATE TABLE categories (
        id UUID PRIMARY KEY,
        company_id UUID NOT NULL
          REFERENCES companies (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('payable', 'receivable')),
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE UNIQUE INDEX categories_company_name_kind_idx
        ON categories (company_id, lower(name), kind);
    `,
  },
  {
    // Refresh tokens opacos: só o hash SHA-256 é guardado, nunca o token
    // em texto puro. `revoked_at` marca rotação, logout ou reuso detectado.
    id: '0003_refresh_tokens',
    sql: `
      CREATE TABLE refresh_tokens (
        id UUID PRIMARY KEY,
        user_id UUID NOT NULL
          REFERENCES users (id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL
      );
      CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);
    `,
  },
  {
    // Dono das contas: cada conta pertence a uma empresa (tenant) e toda
    // consulta filtra por company_id vindo do token. A coluna nasce
    // anulável porque linhas criadas antes da autenticação não têm dono;
    // elas ficam órfãs e inacessíveis (nenhuma empresa as enxerga), em vez
    // de serem atribuídas a uma empresa qualquer. Contas novas sempre
    // gravam company_id.
    id: '0004_account_entries_company',
    sql: `
      ALTER TABLE account_entries
        ADD COLUMN company_id UUID
          REFERENCES companies (id) ON DELETE CASCADE;
      CREATE INDEX account_entries_company_due_date_idx
        ON account_entries (company_id, due_date);
    `,
  },
];

/** Aplica as migrations pendentes numa transação; seguro rodar de novo. */
export async function runMigrations(pool: Pool): Promise<string[]> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id TEXT PRIMARY KEY,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    );
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM schema_migrations',
    );
    const applied = new Set(rows.map((row) => row.id));
    const ran: string[] = [];
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.id)) continue;
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [
        migration.id,
      ]);
      ran.push(migration.id);
    }
    await client.query('COMMIT');
    return ran;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
