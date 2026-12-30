import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  ACCOUNTS_REPOSITORY,
  InMemoryAccountsRepository,
  type AccountsRepository,
} from './accounts.repository';
import type {
  AccountEntry,
  AccountEntryView,
  AccountsSummary,
  CashFlowProjection,
  CreateEntryInput,
  EntryKind,
  EntryStatus,
  ListFilters,
  SettleInput,
  UpdateEntryInput,
} from './accounts.types';

export type {
  AccountEntry,
  AccountEntryView,
  AccountsSummary,
  CashFlowPeriod,
  CashFlowProjection,
  CreateEntryInput,
  EntryKind,
  EntryStatus,
  ListFilters,
  SettleInput,
  Settlement,
  UpdateEntryInput,
} from './accounts.types';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BadRequestException(`${field} é obrigatório`);
  }
  return value.trim();
}

function requirePositiveCents(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new BadRequestException(
      `${field} deve ser um inteiro positivo em centavos`,
    );
  }
  return value;
}

function requireDate(value: unknown, field: string): string {
  const text = requireText(value, field);
  if (!DATE_RE.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
    throw new BadRequestException(`${field} deve estar no formato AAAA-MM-DD`);
  }
  return text;
}

/**
 * Contas a pagar/receber com baixa (total ou parcial) e histórico auditável.
 *
 * A persistência fica atrás de `AccountsRepository`: PostgreSQL quando há
 * `DATABASE_URL`, memória caso contrário (dev/testes). Valores sempre em
 * centavos (inteiro), nunca ponto flutuante.
 *
 * Todo método recebe `companyId` (empresa do token JWT): conta de outra
 * empresa responde como inexistente (404), nunca vaza para o vizinho.
 */
@Injectable()
export class AccountsService {
  constructor(
    @Inject(ACCOUNTS_REPOSITORY)
    private readonly repository: AccountsRepository = new InMemoryAccountsRepository(),
  ) {}

  async create(
    companyId: string,
    input: CreateEntryInput,
  ): Promise<AccountEntryView> {
    if (input.kind !== 'payable' && input.kind !== 'receivable') {
      throw new BadRequestException('kind deve ser "payable" ou "receivable"');
    }
    const now = new Date().toISOString();
    const entry: AccountEntry = {
      id: randomUUID(),
      companyId,
      kind: input.kind,
      description: requireText(input.description, 'description'),
      counterparty: requireText(input.counterparty, 'counterparty'),
      category: requireText(input.category, 'category'),
      amountCents: requirePositiveCents(input.amountCents, 'amountCents'),
      dueDate: requireDate(input.dueDate, 'dueDate'),
      settlements: [],
      createdAt: now,
      updatedAt: now,
    };
    await this.repository.insert(entry);
    return this.view(entry);
  }

  async list(
    companyId: string,
    filters: ListFilters = {},
  ): Promise<AccountEntryView[]> {
    if (filters.from !== undefined) requireDate(filters.from, 'from');
    if (filters.to !== undefined) requireDate(filters.to, 'to');
    return (await this.repository.listByCompany(companyId))
      .map((entry) => this.view(entry))
      .filter(
        (entry) =>
          (filters.kind === undefined || entry.kind === filters.kind) &&
          (filters.status === undefined || entry.status === filters.status) &&
          (filters.from === undefined || entry.dueDate >= filters.from) &&
          (filters.to === undefined || entry.dueDate <= filters.to),
      )
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  async get(companyId: string, id: string): Promise<AccountEntryView> {
    return this.view(await this.find(companyId, id));
  }

  async update(
    companyId: string,
    id: string,
    input: UpdateEntryInput,
  ): Promise<AccountEntryView> {
    const entry = await this.find(companyId, id);
    if (input.description !== undefined) {
      entry.description = requireText(input.description, 'description');
    }
    if (input.counterparty !== undefined) {
      entry.counterparty = requireText(input.counterparty, 'counterparty');
    }
    if (input.category !== undefined) {
      entry.category = requireText(input.category, 'category');
    }
    if (input.dueDate !== undefined) {
      entry.dueDate = requireDate(input.dueDate, 'dueDate');
    }
    if (input.amountCents !== undefined) {
      const amount = requirePositiveCents(input.amountCents, 'amountCents');
      if (amount < this.paidCents(entry)) {
        throw new ConflictException(
          'amountCents não pode ficar abaixo do total já baixado',
        );
      }
      entry.amountCents = amount;
    }
    entry.updatedAt = new Date().toISOString();
    await this.repository.update(entry);
    return this.view(entry);
  }

  async remove(companyId: string, id: string): Promise<void> {
    const entry = await this.find(companyId, id);
    if (entry.settlements.length > 0) {
      throw new ConflictException(
        'conta com baixa registrada não pode ser excluída (histórico auditável)',
      );
    }
    await this.repository.delete(companyId, id);
  }

  /** Registra uma baixa total ou parcial, com data, valor e quem registrou. */
  async settle(
    companyId: string,
    id: string,
    input: SettleInput,
  ): Promise<AccountEntryView> {
    const entry = await this.find(companyId, id);
    const amount = requirePositiveCents(input.amountCents, 'amountCents');
    const remaining = entry.amountCents - this.paidCents(entry);
    if (remaining <= 0) {
      throw new ConflictException('conta já está totalmente baixada');
    }
    if (amount > remaining) {
      throw new BadRequestException(
        `amountCents excede o saldo em aberto (${remaining} centavos)`,
      );
    }
    const paidAt =
      input.paidAt === undefined
        ? new Date().toISOString()
        : requireText(input.paidAt, 'paidAt');
    if (Number.isNaN(Date.parse(paidAt))) {
      throw new BadRequestException('paidAt deve ser uma data ISO válida');
    }
    const settlement = {
      id: randomUUID(),
      amountCents: amount,
      paidAt: new Date(paidAt).toISOString(),
      recordedBy: requireText(input.recordedBy, 'recordedBy'),
    };
    const updatedAt = new Date().toISOString();
    const recorded = await this.repository.addSettlement(
      companyId,
      id,
      settlement,
      updatedAt,
    );
    if (!recorded) {
      throw new NotFoundException(`conta ${id} não encontrada`);
    }
    entry.settlements.push(settlement);
    entry.updatedAt = updatedAt;
    return this.view(entry);
  }

  async summary(companyId: string): Promise<AccountsSummary> {
    return this.summarize(await this.repository.listByCompany(companyId));
  }

  private summarize(entries: AccountEntry[]): AccountsSummary {
    let receivableOpen = 0;
    let payableOpen = 0;
    let receivableSettled = 0;
    let payableSettled = 0;
    for (const entry of entries) {
      const paid = this.paidCents(entry);
      const remaining = entry.amountCents - paid;
      if (entry.kind === 'receivable') {
        receivableOpen += remaining;
        receivableSettled += paid;
      } else {
        payableOpen += remaining;
        payableSettled += paid;
      }
    }
    const netSettled = receivableSettled - payableSettled;
    return {
      receivableOpenCents: receivableOpen,
      payableOpenCents: payableOpen,
      receivableSettledCents: receivableSettled,
      payableSettledCents: payableSettled,
      netSettledCents: netSettled,
      projectedNetCents: netSettled + receivableOpen - payableOpen,
    };
  }

  /**
   * Projeção de fluxo de caixa por horizonte (padrão 30/60/90 dias).
   * Contas atrasadas entram em todos os horizontes: já venceram, então
   * afetam o caixa imediato. Baixas parciais contam só pelo saldo restante.
   */
  async cashFlow(
    companyId: string,
    days: number[] = [30, 60, 90],
    referenceDate: string = new Date().toISOString().slice(0, 10),
  ): Promise<CashFlowProjection> {
    const reference = requireDate(referenceDate, 'referenceDate');
    if (
      days.length === 0 ||
      days.some((d) => !Number.isInteger(d) || d < 1 || d > 365)
    ) {
      throw new BadRequestException(
        'days deve listar horizontes inteiros entre 1 e 365',
      );
    }
    const horizons = [...new Set(days)].sort((a, b) => a - b);
    const entries = await this.repository.listByCompany(companyId);
    const views = entries.map((entry) => this.view(entry));
    const currentBalanceCents = this.summarize(entries).netSettledCents;
    const overdueEntries = views
      .filter((entry) => entry.remainingCents > 0 && entry.dueDate < reference)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const sumRemaining = (
      entries: AccountEntryView[],
      kind: EntryKind,
    ): number =>
      entries
        .filter((entry) => entry.kind === kind)
        .reduce((sum, entry) => sum + entry.remainingCents, 0);

    return {
      referenceDate: reference,
      currentBalanceCents,
      overdueReceivableCents: sumRemaining(overdueEntries, 'receivable'),
      overduePayableCents: sumRemaining(overdueEntries, 'payable'),
      overdueEntries,
      periods: horizons.map((horizon) => {
        const until = addDays(reference, horizon);
        const due = views.filter(
          (entry) => entry.remainingCents > 0 && entry.dueDate <= until,
        );
        const inflowCents = sumRemaining(due, 'receivable');
        const outflowCents = sumRemaining(due, 'payable');
        return {
          days: horizon,
          until,
          inflowCents,
          outflowCents,
          netCents: inflowCents - outflowCents,
          projectedBalanceCents:
            currentBalanceCents + inflowCents - outflowCents,
        };
      }),
    };
  }

  private async find(
    companyId: string,
    id: string,
  ): Promise<AccountEntry> {
    const entry = await this.repository.findById(companyId, id);
    if (!entry) {
      throw new NotFoundException(`conta ${id} não encontrada`);
    }
    return entry;
  }

  private paidCents(entry: AccountEntry): number {
    return entry.settlements.reduce((sum, s) => sum + s.amountCents, 0);
  }

  private view(entry: AccountEntry): AccountEntryView {
    const paidCents = this.paidCents(entry);
    const remainingCents = entry.amountCents - paidCents;
    const today = new Date().toISOString().slice(0, 10);
    let status: EntryStatus;
    if (remainingCents <= 0) {
      status = 'paid';
    } else if (entry.dueDate < today) {
      status = 'overdue';
    } else if (paidCents > 0) {
      status = 'partially_paid';
    } else {
      status = 'open';
    }
    return { ...entry, settlements: [...entry.settlements], paidCents, remainingCents, status };
  }
}
