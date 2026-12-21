# Arquitetura — FluxoClaro

## Visão geral

Aplicação web multi-tenant: cada empresa enxerga apenas os próprios dados. Frontend React consome uma API REST em NestJS; PostgreSQL guarda os dados relacionais (lançamentos financeiros pedem integridade e transações).

```
[React + TS] ──HTTPS/JSON──> [NestJS API] ──> [PostgreSQL]
                                  │
                                  └──> [fila de alertas / e-mail]
```

## Módulos da API

| Módulo | Responsabilidade |
| --- | --- |
| `auth` | Login, JWT + refresh token com rotação |
| `companies` | Empresa (tenant) e membros com papéis |
| `accounts` | Contas a pagar/receber, baixa, estorno |
| `categories` | Categorias de receita/despesa por empresa |
| `cashflow` | Saldo, projeção e relatórios agregados |
| `imports` | Importação CSV com prévia e deduplicação |
| `alerts` | Regras de vencimento/atraso e envio de e-mail |

## Modelo de dados inicial

- **companies**: id, name, created_at
- **users**: id, company_id, name, email (único), password_hash, role
- **categories**: id, company_id, name, kind (`income` | `expense`)
- **entries** (lançamentos): id, company_id, category_id, kind (`payable` | `receivable`), description, counterparty, amount_cents, due_date, paid_at (nulo = em aberto), created_at
- **import_batches**: id, company_id, filename, rows_total, rows_imported, created_at

Decisões:
- **Dinheiro em centavos** (`amount_cents` inteiro) para evitar erro de ponto flutuante.
- **Baixa é um evento**: `paid_at` registra quando foi pago; estorno limpa o campo e fica no histórico de auditoria.
- **Toda consulta filtra por `company_id`** vindo do token, nunca do corpo da requisição.
- **Projeção de fluxo de caixa** soma lançamentos em aberto por data de vencimento sobre o saldo realizado.

## Qualidade

- Testes unitários nas regras de negócio (projeção, alertas, deduplicação).
- Testes de integração da API com banco descartável.
- CI no GitHub Actions em todo pull request: lint, testes e build.
