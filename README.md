# FluxoClaro

> Controle financeiro simples e direto para pequenas empresas que ainda organizam contas a pagar e receber em planilhas soltas.

**Status:** 🚧 Em desenvolvimento

## O problema

Pequenos negócios perdem dinheiro por falta de visibilidade: boleto que vence sem aviso, cliente que atrasa e ninguém percebe, saldo que só é descoberto no fim do mês. Planilhas ajudam, mas não alertam, não têm histórico confiável e quebram fácil quando mais de uma pessoa mexe.

## A solução

O FluxoClaro centraliza as contas a pagar e a receber, mostra o fluxo de caixa projetado e avisa antes do vencimento — sem exigir que o dono da empresa vire contador.

## Funcionalidades planejadas

- [ ] Cadastro de contas a pagar e a receber (valor, vencimento, categoria, contraparte)
- [ ] Baixa de pagamentos e recebimentos com histórico
- [ ] Fluxo de caixa: saldo atual e projeção dos próximos 30/60/90 dias
- [ ] Alertas de vencimento próximo e de contas atrasadas
- [ ] Importação de lançamentos via CSV (extrato bancário e planilhas)
- [ ] Relatórios por categoria e por período, com exportação
- [ ] Autenticação e controle de acesso por empresa (multi-tenant)

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | React + TypeScript + Vite |
| Backend | NestJS (Node.js + TypeScript) |
| Banco de dados | PostgreSQL |
| Testes | Jest (unitários e integração) |
| CI | GitHub Actions |
| Infra local | Docker Compose |

## Como rodar

> O código ainda está sendo construído. Quando o MVP estiver pronto, esta seção terá o passo a passo completo. A meta é: `docker compose up` sobe banco e API; `npm run dev` sobe o frontend.

## Roadmap

Veja [docs/ROADMAP.md](docs/ROADMAP.md) para as fases do projeto e [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para as decisões de arquitetura e o modelo de dados.

## Licença

MIT
