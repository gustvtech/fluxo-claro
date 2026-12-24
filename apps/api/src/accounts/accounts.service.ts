import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';

export type EntryKind = 'payable' | 'receivable';
export type EntryStatus = 'open' | 'partially_paid' | 'paid' | 'overdue';

export interface Settlement {
  id: string;
  amountCents: number;
  paidAt: string;
  recordedBy: string;
}

export interface AccountEntry {
  id: string;
  kind: EntryKind;
  description: string;
  counterparty: string;
  category: string;
  amountCents: number;
  dueDate: string;
  settlements: Settlement[];
  createdAt: string;
  updatedAt: string;
}

export interface AccountEntryView extends AccountEntry {
  paidCents: number;
  remainingCents: number;
  status: EntryStatus;
}

export interface CreateEntryInput {
  kind: EntryKind;
  description: string;
  counterparty: string;
  category: string;
  amountCents: number;
  dueDate: string;
}

export type UpdateEntryInput = Partial<Omit<CreateEntryInput, 'kind'>>;

export interface SettleInput {
  amountCents: number;
  paidAt?: string;
  recordedBy: string;
}

export interface ListFilters {
  kind?: EntryKind;
  status?: EntryStatus;
  from?: string;
  to?: string;
}

export interface AccountsSummary {
  receivableOpenCents: number;
  payableOpenCents: number;
  receivableSettledCents: number;
  payableSettledCents: number;
  /** Realizado: recebimentos baixados menos pagamentos baixados. */
  netSettledCents: number;
  /** Projetado: realizado + a receber em aberto - a pagar em aberto. */
  projectedNetCents: number;
}

export interface CashFlowPeriod {
  days: number;
  /** Último dia considerado (AAAA-MM-DD), inclusive. */
  until: string;
  /** Saldo em aberto a receber com vencimento até `until` (inclui atrasadas). */
  inflowCents: number;
  /** Saldo em aberto a pagar com vencimento até `until` (inclui atrasadas). */
  outflowCents: number;
  netCents: number;
  /** Saldo atual realizado + entradas previstas - saídas previstas. */
  projectedBalanceCents: number;
}

export interface CashFlowProjection {
  referenceDate: string;
  /** Realizado: recebimentos baixados menos pagamentos baixados. */
  currentBalanceCents: number;
  overdueReceivableCents: number;
  overduePayableCents: number;
  /** Contas vencidas e ainda em aberto, da mais antiga para a mais recente. */
  overdueEntries: AccountEntryView[];
  periods: CashFlowPeriod[];
}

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
 * O armazenamento é em memória nesta etapa do MVP; a interface pública do
 * serviço é o contrato que a implementação com PostgreSQL vai assumir na
 * etapa de modelo de dados/migrations do roadmap. Valores sempre em
 * centavos (inteiro), nunca ponto flutuante.
 */
@Injectable()
export class AccountsService {
  private readonly entries = new Map<string, AccountEntry>();

  create(input: CreateEntryInput): AccountEntryView {
    if (input.kind !== 'payable' && input.kind !== 'receivable') {
      throw new BadRequestException('kind deve ser "payable" ou "receivable"');
    }
    const now = new Date().toISOString();
    const entry: AccountEntry = {
      id: randomUUID(),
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
    this.entries.set(entry.id, entry);
    return this.view(entry);
  }

  list(filters: ListFilters = {}): AccountEntryView[] {
    if (filters.from !== undefined) requireDate(filters.from, 'from');
    if (filters.to !== undefined) requireDate(filters.to, 'to');
    return [...this.entries.values()]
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

  get(id: string): AccountEntryView {
    return this.view(this.find(id));
  }

  update(id: string, input: UpdateEntryInput): AccountEntryView {
    const entry = this.find(id);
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
    return this.view(entry);
  }

  remove(id: string): void {
    const entry = this.find(id);
    if (entry.settlements.length > 0) {
      throw new ConflictException(
        'conta com baixa registrada não pode ser excluída (histórico auditável)',
      );
    }
    this.entries.delete(id);
  }

  /** Registra uma baixa total ou parcial, com data, valor e quem registrou. */
  settle(id: string, input: SettleInput): AccountEntryView {
    const entry = this.find(id);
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
    entry.settlements.push({
      id: randomUUID(),
      amountCents: amount,
      paidAt: new Date(paidAt).toISOString(),
      recordedBy: requireText(input.recordedBy, 'recordedBy'),
    });
    entry.updatedAt = new Date().toISOString();
    return this.view(entry);
  }

  summary(): AccountsSummary {
    let receivableOpen = 0;
    let payableOpen = 0;
    let receivableSettled = 0;
    let payableSettled = 0;
    for (const entry of this.entries.values()) {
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
  cashFlow(
    days: number[] = [30, 60, 90],
    referenceDate: string = new Date().toISOString().slice(0, 10),
  ): CashFlowProjection {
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
    const views = [...this.entries.values()].map((entry) => this.view(entry));
    const currentBalanceCents = this.summary().netSettledCents;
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

  private find(id: string): AccountEntry {
    const entry = this.entries.get(id);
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
