/** Tipos do endpoint GET /api/accounts/cash-flow (valores em centavos). */
export interface CashFlowPeriod {
  days: number;
  until: string;
  inflowCents: number;
  outflowCents: number;
  netCents: number;
  projectedBalanceCents: number;
}

export interface OverdueEntry {
  id: string;
  kind: 'payable' | 'receivable';
  description: string;
  counterparty: string;
  dueDate: string;
  remainingCents: number;
}

export interface CashFlowProjection {
  referenceDate: string;
  currentBalanceCents: number;
  overdueReceivableCents: number;
  overduePayableCents: number;
  overdueEntries: OverdueEntry[];
  periods: CashFlowPeriod[];
}

export async function fetchCashFlow(): Promise<CashFlowProjection> {
  const response = await fetch('/api/accounts/cash-flow?days=30,60,90');
  if (!response.ok) {
    throw new Error(`cash-flow respondeu ${response.status}`);
  }
  return (await response.json()) as CashFlowProjection;
}

/** '2027-01-31' -> '31/01/2027', sem depender de fuso horário. */
export function formatDateBR(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}
