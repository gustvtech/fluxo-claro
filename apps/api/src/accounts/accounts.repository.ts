import type { AccountEntry, Settlement } from './accounts.types';

/** Token de injeção do repositório de contas (memória ou PostgreSQL). */
export const ACCOUNTS_REPOSITORY = 'ACCOUNTS_REPOSITORY';

/**
 * Persistência das contas a pagar/receber. O serviço de negócio depende só
 * desta interface: em produção entra a implementação PostgreSQL; sem
 * `DATABASE_URL` (dev/testes) entra a em memória, com o mesmo comportamento.
 */
export interface AccountsRepository {
  insert(entry: AccountEntry): Promise<void>;
  findById(id: string): Promise<AccountEntry | null>;
  listAll(): Promise<AccountEntry[]>;
  update(entry: AccountEntry): Promise<void>;
  delete(id: string): Promise<void>;
  addSettlement(
    entryId: string,
    settlement: Settlement,
    updatedAt: string,
  ): Promise<void>;
}

export class InMemoryAccountsRepository implements AccountsRepository {
  private readonly entries = new Map<string, AccountEntry>();

  insert(entry: AccountEntry): Promise<void> {
    this.entries.set(entry.id, structuredClone(entry));
    return Promise.resolve();
  }

  findById(id: string): Promise<AccountEntry | null> {
    const entry = this.entries.get(id);
    return Promise.resolve(entry ? structuredClone(entry) : null);
  }

  listAll(): Promise<AccountEntry[]> {
    return Promise.resolve(
      [...this.entries.values()].map((entry) => structuredClone(entry)),
    );
  }

  update(entry: AccountEntry): Promise<void> {
    this.entries.set(entry.id, structuredClone(entry));
    return Promise.resolve();
  }

  delete(id: string): Promise<void> {
    this.entries.delete(id);
    return Promise.resolve();
  }

  addSettlement(
    entryId: string,
    settlement: Settlement,
    updatedAt: string,
  ): Promise<void> {
    const entry = this.entries.get(entryId);
    if (entry) {
      entry.settlements.push(structuredClone(settlement));
      entry.updatedAt = updatedAt;
    }
    return Promise.resolve();
  }
}
