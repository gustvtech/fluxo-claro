import type { AccountEntry, Settlement } from './accounts.types';

/** Token de injeção do repositório de contas (memória ou PostgreSQL). */
export const ACCOUNTS_REPOSITORY = 'ACCOUNTS_REPOSITORY';

/**
 * Persistência das contas a pagar/receber. O serviço de negócio depende só
 * desta interface: em produção entra a implementação PostgreSQL; sem
 * `DATABASE_URL` (dev/testes) entra a em memória, com o mesmo comportamento.
 *
 * Toda leitura/escrita é escopada pela empresa (`companyId`, vinda do
 * token): conta de outra empresa é indistinguível de conta inexistente.
 */
export interface AccountsRepository {
  insert(entry: AccountEntry): Promise<void>;
  findById(companyId: string, id: string): Promise<AccountEntry | null>;
  listByCompany(companyId: string): Promise<AccountEntry[]>;
  update(entry: AccountEntry): Promise<void>;
  delete(companyId: string, id: string): Promise<void>;
  /** Retorna `false` se a conta não existe ou é de outra empresa. */
  addSettlement(
    companyId: string,
    entryId: string,
    settlement: Settlement,
    updatedAt: string,
  ): Promise<boolean>;
}

export class InMemoryAccountsRepository implements AccountsRepository {
  private readonly entries = new Map<string, AccountEntry>();

  insert(entry: AccountEntry): Promise<void> {
    this.entries.set(entry.id, structuredClone(entry));
    return Promise.resolve();
  }

  findById(companyId: string, id: string): Promise<AccountEntry | null> {
    const entry = this.entries.get(id);
    if (!entry || entry.companyId !== companyId) {
      return Promise.resolve(null);
    }
    return Promise.resolve(structuredClone(entry));
  }

  listByCompany(companyId: string): Promise<AccountEntry[]> {
    return Promise.resolve(
      [...this.entries.values()]
        .filter((entry) => entry.companyId === companyId)
        .map((entry) => structuredClone(entry)),
    );
  }

  update(entry: AccountEntry): Promise<void> {
    const existing = this.entries.get(entry.id);
    if (existing && existing.companyId === entry.companyId) {
      this.entries.set(entry.id, structuredClone(entry));
    }
    return Promise.resolve();
  }

  delete(companyId: string, id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (entry && entry.companyId === companyId) {
      this.entries.delete(id);
    }
    return Promise.resolve();
  }

  addSettlement(
    companyId: string,
    entryId: string,
    settlement: Settlement,
    updatedAt: string,
  ): Promise<boolean> {
    const entry = this.entries.get(entryId);
    if (!entry || entry.companyId !== companyId) {
      return Promise.resolve(false);
    }
    entry.settlements.push(structuredClone(settlement));
    entry.updatedAt = updatedAt;
    return Promise.resolve(true);
  }
}
