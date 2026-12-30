import { useEffect, useState } from 'react';
import { formatBRL } from './lib/money';
import {
  fetchCashFlow,
  formatDateBR,
  type CashFlowProjection,
} from './lib/cashFlow';

type ApiState = 'checking' | 'online' | 'offline';

export function App() {
  const [apiState, setApiState] = useState<ApiState>('checking');
  const [projection, setProjection] = useState<CashFlowProjection | null>(
    null,
  );
  const [needsLogin, setNeedsLogin] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((response) => {
        if (!cancelled) setApiState(response.ok ? 'online' : 'offline');
      })
      .catch(() => {
        if (!cancelled) setApiState('offline');
      });
    fetchCashFlow()
      .then((data) => {
        if (!cancelled) setProjection(data);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setProjection(null);
        // As rotas de contas exigem login (401); a tela de login é a
        // próxima etapa, então por enquanto só avisamos.
        setNeedsLogin(
          error instanceof Error && error.message.includes('401'),
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="page">
      <header>
        <h1>FluxoClaro</h1>
        <p>Controle financeiro simples para pequenas empresas.</p>
        <p className="hint">
          API: <strong data-state={apiState}>{apiState}</strong>
        </p>
      </header>

      <section className="card" aria-label="Fluxo de caixa projetado">
        <h2>Fluxo de caixa</h2>
        {projection === null ? (
          <p className="hint">
            {needsLogin ? (
              <>
                As contas agora são protegidas por login: cada empresa só
                enxerga os próprios dados. A tela de login está a caminho;
                por enquanto, use a API com o token de{' '}
                <code>POST /api/auth/login</code>.
              </>
            ) : (
              <>
                Sem dados da API no momento. Suba a API com{' '}
                <code>docker compose up</code> ou{' '}
                <code>npm run dev:api</code> e recarregue a página.
              </>
            )}
          </p>
        ) : (
          <>
            <p>
              Saldo atual (realizado):{' '}
              <strong>{formatBRL(projection.currentBalanceCents)}</strong>{' '}
              <span className="hint">
                em {formatDateBR(projection.referenceDate)}
              </span>
            </p>

            <table className="projection">
              <thead>
                <tr>
                  <th>Horizonte</th>
                  <th>Entradas previstas</th>
                  <th>Saídas previstas</th>
                  <th>Saldo projetado</th>
                </tr>
              </thead>
              <tbody>
                {projection.periods.map((period) => (
                  <tr key={period.days}>
                    <td>
                      {period.days} dias
                      <span className="hint">
                        {' '}
                        até {formatDateBR(period.until)}
                      </span>
                    </td>
                    <td className="inflow">
                      {formatBRL(period.inflowCents)}
                    </td>
                    <td className="outflow">
                      {formatBRL(period.outflowCents)}
                    </td>
                    <td
                      className={
                        period.projectedBalanceCents < 0
                          ? 'outflow'
                          : undefined
                      }
                    >
                      <strong>
                        {formatBRL(period.projectedBalanceCents)}
                      </strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">
              Contas atrasadas já entram em todos os horizontes: elas afetam
              o caixa imediato.
            </p>

            {projection.overdueEntries.length > 0 && (
              <div className="overdue" role="alert">
                <h3>
                  Contas atrasadas ({projection.overdueEntries.length})
                </h3>
                <p>
                  A receber: {formatBRL(projection.overdueReceivableCents)} ·
                  A pagar: {formatBRL(projection.overduePayableCents)}
                </p>
                <ul>
                  {projection.overdueEntries.map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.description}</strong> —{' '}
                      {entry.counterparty} · venceu em{' '}
                      {formatDateBR(entry.dueDate)} ·{' '}
                      {entry.kind === 'payable' ? 'a pagar' : 'a receber'}{' '}
                      {formatBRL(entry.remainingCents)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <section className="card">
        <h2>Em construção</h2>
        <ul>
          <li>Tela de login e contas ligadas às categorias da empresa</li>
          <li>Alertas de vencimento e importação via CSV</li>
        </ul>
      </section>
    </main>
  );
}
