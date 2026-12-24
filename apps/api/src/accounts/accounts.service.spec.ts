import { describe, expect, it } from 'vitest';
import { AccountsService, type CreateEntryInput } from './accounts.service';

const base: CreateEntryInput = {
  kind: 'payable',
  description: 'Aluguel do ponto',
  counterparty: 'Imobiliária Exemplo',
  category: 'Estrutura',
  amountCents: 150_000,
  dueDate: '2999-01-10',
};

describe('AccountsService', () => {
  it('cria conta em aberto com saldo integral', () => {
    const service = new AccountsService();
    const entry = service.create(base);
    expect(entry.status).toBe('open');
    expect(entry.paidCents).toBe(0);
    expect(entry.remainingCents).toBe(150_000);
  });

  it('marca conta vencida e sem baixa como overdue', () => {
    const service = new AccountsService();
    const entry = service.create({ ...base, dueDate: '2020-01-10' });
    expect(entry.status).toBe('overdue');
  });

  it('baixa parcial registra data, valor e usuário; baixa total fecha a conta', () => {
    const service = new AccountsService();
    const entry = service.create(base);

    const partial = service.settle(entry.id, {
      amountCents: 50_000,
      paidAt: '2026-12-23T12:00:00Z',
      recordedBy: 'maria',
    });
    expect(partial.status).toBe('partially_paid');
    expect(partial.remainingCents).toBe(100_000);
    expect(partial.settlements).toEqual([
      expect.objectContaining({
        amountCents: 50_000,
        paidAt: '2026-12-23T12:00:00.000Z',
        recordedBy: 'maria',
      }),
    ]);

    const done = service.settle(entry.id, {
      amountCents: 100_000,
      recordedBy: 'maria',
    });
    expect(done.status).toBe('paid');
    expect(done.remainingCents).toBe(0);
    expect(done.settlements).toHaveLength(2);
  });

  it('rejeita baixa acima do saldo e baixa em conta já quitada', () => {
    const service = new AccountsService();
    const entry = service.create(base);
    expect(() =>
      service.settle(entry.id, { amountCents: 150_001, recordedBy: 'maria' }),
    ).toThrow(/excede o saldo/);

    service.settle(entry.id, { amountCents: 150_000, recordedBy: 'maria' });
    expect(() =>
      service.settle(entry.id, { amountCents: 1, recordedBy: 'maria' }),
    ).toThrow(/totalmente baixada/);
  });

  it('não exclui conta com baixa e não reduz valor abaixo do baixado', () => {
    const service = new AccountsService();
    const entry = service.create(base);
    service.settle(entry.id, { amountCents: 10_000, recordedBy: 'maria' });
    expect(() => service.remove(entry.id)).toThrow(/histórico auditável/);
    expect(() => service.update(entry.id, { amountCents: 9_999 })).toThrow(
      /abaixo do total já baixado/,
    );
  });

  it('filtra por tipo, status e período de vencimento', () => {
    const service = new AccountsService();
    service.create(base);
    service.create({
      ...base,
      kind: 'receivable',
      description: 'Venda a prazo',
      dueDate: '2999-02-01',
    });
    service.create({ ...base, description: 'Vencida', dueDate: '2020-05-01' });

    expect(service.list({ kind: 'receivable' })).toHaveLength(1);
    expect(service.list({ status: 'overdue' })).toHaveLength(1);
    expect(
      service.list({ from: '2999-01-01', to: '2999-01-31' }),
    ).toHaveLength(1);
  });

  it('resume saldo realizado e projetado em centavos', () => {
    const service = new AccountsService();
    const receivable = service.create({
      ...base,
      kind: 'receivable',
      amountCents: 200_000,
    });
    const payable = service.create(base);
    service.settle(receivable.id, {
      amountCents: 200_000,
      recordedBy: 'maria',
    });
    service.settle(payable.id, { amountCents: 50_000, recordedBy: 'maria' });

    expect(service.summary()).toEqual({
      receivableOpenCents: 0,
      payableOpenCents: 100_000,
      receivableSettledCents: 200_000,
      payableSettledCents: 50_000,
      netSettledCents: 150_000,
      projectedNetCents: 50_000,
    });
  });

  it('valida valor positivo em centavos e data de vencimento', () => {
    const service = new AccountsService();
    expect(() => service.create({ ...base, amountCents: 10.5 })).toThrow(
      /centavos/,
    );
    expect(() => service.create({ ...base, dueDate: '10/01/2999' })).toThrow(
      /AAAA-MM-DD/,
    );
  });

  it('projeta fluxo de caixa em 30/60/90 dias com atrasadas em todos os horizontes', () => {
    const service = new AccountsService();
    const ref = '2027-01-01';
    // Realizado: +R$ 1.000,00 recebidos.
    const received = service.create({ ...base, kind: 'receivable', amountCents: 100_000, dueDate: '2026-12-20' });
    service.settle(received.id, { amountCents: 100_000, recordedBy: 'maria' });
    // Atrasada a pagar: R$ 200,00 (entra em todos os horizontes).
    service.create({ ...base, amountCents: 20_000, dueDate: '2026-12-28' });
    // A receber em 15 dias, com baixa parcial: restam R$ 300,00.
    const soon = service.create({ ...base, kind: 'receivable', amountCents: 40_000, dueDate: '2027-01-16' });
    service.settle(soon.id, { amountCents: 10_000, recordedBy: 'maria' });
    // A pagar em 45 dias: só entra a partir de 60.
    service.create({ ...base, amountCents: 50_000, dueDate: '2027-02-15' });
    // A receber em 120 dias: fora dos três horizontes.
    service.create({ ...base, kind: 'receivable', amountCents: 90_000, dueDate: '2027-05-01' });

    const projection = service.cashFlow([90, 30, 60, 30], ref);
    expect(projection.referenceDate).toBe(ref);
    expect(projection.currentBalanceCents).toBe(110_000);
    expect(projection.overduePayableCents).toBe(20_000);
    expect(projection.overdueReceivableCents).toBe(0);
    expect(projection.overdueEntries).toHaveLength(1);
    expect(projection.periods).toEqual([
      { days: 30, until: '2027-01-31', inflowCents: 30_000, outflowCents: 20_000, netCents: 10_000, projectedBalanceCents: 120_000 },
      { days: 60, until: '2027-03-02', inflowCents: 30_000, outflowCents: 70_000, netCents: -40_000, projectedBalanceCents: 70_000 },
      { days: 90, until: '2027-04-01', inflowCents: 30_000, outflowCents: 70_000, netCents: -40_000, projectedBalanceCents: 70_000 },
    ]);
  });

  it('rejeita horizonte inválido na projeção', () => {
    const service = new AccountsService();
    expect(() => service.cashFlow([])).toThrow(/days/);
    expect(() => service.cashFlow([0])).toThrow(/days/);
    expect(() => service.cashFlow([30.5])).toThrow(/days/);
    expect(() => service.cashFlow([30], '01/01/2027')).toThrow(/AAAA-MM-DD/);
  });
});
