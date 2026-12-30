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
  /** Empresa dona da conta (tenant), vinda do token — nunca do corpo. */
  companyId: string;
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
  /**
   * Quem registrou a baixa. Na API é preenchido a partir do usuário do
   * token; um valor enviado no corpo da requisição é ignorado.
   */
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
