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

Implementado (migration `0001_account_entries`, aplicada na subida da API
quando há `DATABASE_URL`, registrada em `schema_migrations`):

- **account_entries**: id (UUID), company_id (FK para `companies`, migration `0004`; linhas anteriores à autenticação ficam órfãs e inacessíveis), kind (`payable` | `receivable`), description, counterparty, category, amount_cents (BIGINT > 0), due_date, created_at, updated_at; índices por `due_date`, `(kind, due_date)` e `(company_id, due_date)`
- **settlements**: id (UUID), entry_id (FK `ON DELETE RESTRICT`), amount_cents (BIGINT > 0), paid_at, recorded_by, created_at — cada baixa é um evento, nunca um campo sobrescrito

A persistência fica atrás da interface `AccountsRepository`
(`PostgresAccountsRepository` com SQL parametrizado via `pg`, sem ORM;
`InMemoryAccountsRepository` quando não há `DATABASE_URL`, para dev/testes).

Implementado também (migration `0002_companies_users_categories`):

- **companies**: id, name, created_at
- **users**: id, company_id (FK `ON DELETE CASCADE`), name, email (único
  sem diferenciar maiúsculas), password_hash (scrypt), role (`owner`)
- **categories**: id, company_id (FK `ON DELETE CASCADE`), name, kind
  (`payable` | `receivable`); nome único por empresa e tipo

Cadastro (`POST /api/auth/register`) cria empresa + dono + categorias
padrão numa transação; login devolve access token JWT HS256 de 15 minutos
(`sub`, `companyId`, `role`), assinado com `JWT_SECRET` (mínimo 32
caracteres, sem valor embutido no código), e um refresh token opaco de
30 dias (migration `0003_refresh_tokens`: só o hash SHA-256 é guardado).
`POST /api/auth/refresh` rotaciona o refresh token — o apresentado é
revogado e um novo é emitido; apresentar um já revogado é tratado como
reuso/roubo e revoga todas as sessões do usuário. `POST /api/auth/logout`
revoga a sessão. As rotas de contas são protegidas pelo `JwtAuthGuard`
(Bearer token válido, senão 401; sem `JWT_SECRET`, 503) e toda consulta
filtra por `company_id` vindo do token: conta de outra empresa responde
404, como se não existisse, e a baixa registra o usuário do token. Falta
ligar `category_id` e a tela de login no frontend.

Planejado para as próximas fases:
- **account_entries.category_id**: ligar cada conta a uma categoria da empresa (hoje `category` é texto livre)
- **import_batches**: id, company_id, filename, rows_total, rows_imported, created_at

Decisões:
- **Dinheiro em centavos** (`amount_cents` inteiro) para evitar erro de ponto flutuante.
- **Baixa é um evento**: cada baixa vira uma linha em `settlements` (valor, data, quem registrou); a conta nunca é excluída com baixa registrada, e a FK `ON DELETE RESTRICT` reforça isso no banco.
- **Toda consulta filtra por `company_id`** vindo do token, nunca do corpo da requisição.
- **Projeção de fluxo de caixa** soma lançamentos em aberto por data de vencimento sobre o saldo realizado.

## Qualidade

- Testes unitários nas regras de negócio (projeção, alertas, deduplicação).
- Testes de integração da API com banco descartável.
- CI no GitHub Actions em todo pull request: lint, testes e build.
