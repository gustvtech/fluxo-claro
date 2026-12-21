import { useEffect, useState } from 'react';
import { formatBRL } from './lib/money';

type ApiState = 'checking' | 'online' | 'offline';

export function App() {
  const [apiState, setApiState] = useState<ApiState>('checking');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((response) => {
        if (!cancelled) setApiState(response.ok ? 'online' : 'offline');
      })
      .catch(() => {
        if (!cancelled) setApiState('offline');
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
      </header>

      <section className="card" aria-label="Status do ambiente">
        <h2>Ambiente de desenvolvimento</h2>
        <p>
          API: <strong data-state={apiState}>{apiState}</strong>
        </p>
        <p>
          Exemplo de valor (armazenado em centavos):{' '}
          <strong>{formatBRL(123456)}</strong>
        </p>
        <p className="hint">
          Suba a API e o banco com <code>docker compose up</code> e o frontend
          com <code>npm run dev</code>.
        </p>
      </section>

      <section className="card">
        <h2>Em construção</h2>
        <ul>
          <li>Contas a pagar e a receber com baixa e histórico</li>
          <li>Fluxo de caixa projetado para 30, 60 e 90 dias</li>
          <li>Alertas de vencimento e importação via CSV</li>
        </ul>
      </section>
    </main>
  );
}
