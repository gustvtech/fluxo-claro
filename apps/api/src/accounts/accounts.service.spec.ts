import { describe, expect, it } from 'vitest';
import { AccountsService, type CreateEntryInput } from './accounts.service';

const COMPANY = 'empresa-1';
const OTHER_COMPANY = 'empresa-2';

const base: CreateEntryInput = {
  kind: 'payable',
  description: 'Aluguel do ponto',
  counterparty: 'Imobiliária Exemplo',
  category: 'Estrutura',
  amountCents: 150_000,
  dueDate: '2999-01-10',
};

describe('AccountsService', () => {
  it('cria conta em aberto com saldo integral', async () => {
    const service = new AccountsService();
    const entry = await service.create(COMPANY, base);
    expect(entry.status).toBe('open');
    expect(entry.paidCents).toBe(0);
    expect(entry.remainingCents).toBe(150_000);
  });

  it('marca conta vencida e sem baixa como overdue', async () => {
    const service = new AccountsService();
    const entry = await service.create(COMPANY, { ...base, dueDate: '2020-01-10' });
    expect(entry.status).toBe('overdue');
  });

  it('baixa parcial registra data, valor e usuário; baixa total fecha a conta', async () => {
    const service = new AccountsService();
    const entry = await service.create(COMPANY, base);

    const partial = await service.settle(COMPANY, entry.id, {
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

    const done = await service.settle(COMPANY, entry.id, {
      amountCents: 100_000,
      recordedBy: 'maria',
    });
    expect(done.status).toBe('paid');
    expect(done.remainingCents).toBe(0);
    expect(done.settlements).toHaveLength(2);
  });

  it('rejeita baixa acima do saldo e baixa em conta já quitada', async () => {
    const service = new AccountsService();
    const entry = await service.create(COMPANY, base);
    await expect(
      service.settle(COMPANY, entry.id, { amountCents: 150_001, recordedBy: 'maria' }),
    ).rejects.toThrow(/excede o saldo/);

    await service.settle(COMPANY, entry.id, { amountCents: 150_000, recordedBy: 'maria' });
    await expect(
      service.settle(COMPANY, entry.id, { amountCents: 1, recordedBy: 'maria' }),
    ).rejects.toThrow(/totalmente baixada/);
  });

  it('não exclui conta com baixa e não reduz valor abaixo do baixado', async () => {
    const service = new AccountsService();
    const entry = await service.create(COMPANY, base);
    await service.settle(COMPANY, entry.id, { amountCents: 10_000, recordedBy: 'maria' });
    await expect(
      service.remove(COMPANY, entry.id),
    ).rejects.toThrow(/histórico auditável/);
    await expect(
      service.update(COMPANY, entry.id, { amountCents: 9_999 }),
    ).rejects.toThrow(
      /abaixo do total já baixado/,
    );
  });

  it('filtra por tipo, status e período de vencimento', async () => {
    const service = new AccountsService();
    await service.create(COMPANY, base);
    await service.create(COMPANY, {
      ...base,
      kind: 'receivable',
      description: 'Venda a prazo',
      dueDate: '2999-02-01',
    });
    await service.create(COMPANY, { ...base, description: 'Vencida', dueDate: '2020-05-01' });

    expect(await service.list(COMPANY, { kind: 'receivable' })).toHaveLength(1);
    expect(await service.list(COMPANY, { status: 'overdue' })).toHaveLength(1);
    expect(
      await service.list(COMPANY, { from: '2999-01-01', to: '2999-01-31' }),
    ).toHaveLength(1);
  });

  it('resume saldo realizado e projetado em centavos', async () => {
    const service = new AccountsService();
    const receivable = await service.create(COMPANY, {
      ...base,
      kind: 'receivable',
      amountCents: 200_000,
    });
    const payable = await service.create(COMPANY, base);
    await service.settle(COMPANY, receivable.id, {
      amountCents: 200_000,
      recordedBy: 'maria',
    });
    await service.settle(COMPANY, payable.id, { amountCents: 50_000, recordedBy: 'maria' });

    expect(await service.summary(COMPANY)).toEqual({
      receivableOpenCents: 0,
      payableOpenCents: 100_000,
      receivableSettledCents: 200_000,
      payableSettledCents: 50_000,
      netSettledCents: 150_000,
      projectedNetCents: 50_000,
    });
  });

  it('valida valor positivo em centavos e data de vencimento', async () => {
    const service = new AccountsService();
    await expect(
      service.create(COMPANY, { ...base, amountCents: 10.5 }),
    ).rejects.toThrow(
      /centavos/,
    );
    await expect(
      service.create(COMPANY, { ...base, dueDate: '10/01/2999' }),
    ).rejects.toThrow(
      /AAAA-MM-DD/,
    );
  });

  it('projeta fluxo de caixa em 30/60/90 dias com atrasadas em todos os horizontes', async () => {
    const service = new AccountsService();
    const ref = '2027-01-01';
    // Realizado: +R$ 1.000,00 recebidos.
    const received = await service.create(COMPANY, { ...base, kind: 'receivable', amountCents: 100_000, dueDate: '2026-12-20' });
    await service.settle(COMPANY, received.id, { amountCents: 100_000, recordedBy: 'maria' });
    // Atrasada a pagar: R$ 200,00 (entra em todos os horizontes).
    await service.create(COMPANY, { ...base, amountCents: 20_000, dueDate: '2026-12-28' });
    // A receber em 15 dias, com baixa parcial: restam R$ 300,00.
    const soon = await service.create(COMPANY, { ...base, kind: 'receivable', amountCents: 40_000, dueDate: '2027-01-16' });
    await service.settle(COMPANY, soon.id, { amountCents: 10_000, recordedBy: 'maria' });
    // A pagar em 45 dias: só entra a partir de 60.
    await service.create(COMPANY, { ...base, amountCents: 50_000, dueDate: '2027-02-15' });
    // A receber em 120 dias: fora dos três horizontes.
    await service.create(COMPANY, { ...base, kind: 'receivable', amountCents: 90_000, dueDate: '2027-05-01' });

    const projection = await service.cashFlow(COMPANY, [90, 30, 60, 30], ref);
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

  it('rejeita horizonte inválido na projeção', async () => {
    const service = new AccountsService();
    await expect(
      service.cashFlow(COMPANY, []),
    ).rejects.toThrow(/days/);
    await expect(
      service.cashFlow(COMPANY, [0]),
    ).rejects.toThrow(/days/);
    await expect(
      service.cashFlow(COMPANY, [30.5]),
    ).rejects.toThrow(/days/);
    await expect(
      service.cashFlow(COMPANY, [30], '01/01/2027'),
    ).rejects.toThrow(/AAAA-MM-DD/);
  });
  it('isola as contas por empresa: outra empresa não enxerga nem altera', async () => {
    const service = new AccountsService();
    const entry = await service.create(COMPANY, base);
    expect(entry.companyId).toBe(COMPANY);

    expect(await service.list(OTHER_COMPANY)).toEqual([]);
    expect((await service.summary(OTHER_COMPANY)).payableOpenCents).toBe(0);
    const projection = await service.cashFlow(OTHER_COMPANY);
    expect(projection.periods[0].outflowCents).toBe(0);

    // Conta de outra empresa responde como inexistente (404), sem vazar
    // que ela existe: buscar, editar, baixar e excluir falham igual.
    await expect(service.get(OTHER_COMPANY, entry.id)).rejects.toThrow(
      /não encontrada/,
    );
    await expect(
      service.update(OTHER_COMPANY, entry.id, { description: 'Invasão' }),
    ).rejects.toThrow(/não encontrada/);
    await expect(
      service.settle(OTHER_COMPANY, entry.id, {
        amountCents: 1,
        recordedBy: 'invasor',
      }),
    ).rejects.toThrow(/não encontrada/);
    await expect(service.remove(OTHER_COMPANY, entry.id)).rejects.toThrow(
      /não encontrada/,
    );

    // E a conta original segue intacta para a dona.
    const intact = await service.get(COMPANY, entry.id);
    expect(intact.description).toBe(base.description);
    expect(intact.settlements).toEqual([]);
  });
});
