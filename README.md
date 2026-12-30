# FluxoClaro

> Controle financeiro simples e direto para pequenas empresas que ainda organizam contas a pagar e receber em planilhas soltas.

[![CI](https://github.com/gustvtech/fluxo-claro/actions/workflows/ci.yml/badge.svg)](https://github.com/gustvtech/fluxo-claro/actions/workflows/ci.yml)

**Status:** 🚧 Em desenvolvimento

## O problema

Pequenos negócios perdem dinheiro por falta de visibilidade: boleto que vence sem aviso, cliente que atrasa e ninguém percebe, saldo que só é descoberto no fim do mês. Planilhas ajudam, mas não alertam, não têm histórico confiável e quebram fácil quando mais de uma pessoa mexe.

## A solução

O FluxoClaro centraliza as contas a pagar e a receber, mostra o fluxo de caixa projetado e avisa antes do vencimento — sem exigir que o dono da empresa vire contador.

## Funcionalidades planejadas

- [x] Cadastro de contas a pagar e a receber (valor, vencimento, categoria, contraparte)
- [x] Baixa de pagamentos e recebimentos (total ou parcial) com histórico
- [x] Fluxo de caixa: saldo atual e projeção dos próximos 30/60/90 dias (com contas atrasadas destacadas)
- [ ] Alertas de vencimento próximo e de contas atrasadas
- [ ] Importação de lançamentos via CSV (extrato bancário e planilhas)
- [ ] Relatórios por categoria e por período, com exportação
- [x] Autenticação e controle de acesso por empresa (multi-tenant) — cadastro/login, refresh com rotação e rotas de contas protegidas por JWT, isoladas por empresa

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | React + TypeScript + Vite |
| Backend | NestJS (Node.js + TypeScript) |
| Banco de dados | PostgreSQL |
| Testes | Vitest (unitários) |
| CI | GitHub Actions |
| Infra local | Docker Compose |

## Como rodar

Pré-requisitos: Node.js 22+ e Docker com Compose.

```bash
npm install          # instala as dependências dos workspaces (api + web)
docker compose up    # sobe PostgreSQL (5432) e a API (http://localhost:3000)
npm run dev          # em outro terminal: frontend em http://127.0.0.1:5173
```

- Health check da API: `GET http://localhost:3000/api/health`
- Contas a pagar/receber (exigem login — veja abaixo):
  `POST/GET/PATCH/DELETE /api/accounts` (listagem filtrável por `kind`,
  `status`, `from` e `to`), baixa em `POST /api/accounts/:id/settlements`
  (`amountCents`, `paidAt` opcional; quem registrou vem do token), resumo
  em `GET /api/accounts/summary` e projeção de fluxo de caixa em
  `GET /api/accounts/cash-flow` (horizontes padrão 30/60/90 dias;
  `?days=30,60` para outros, entre 1 e 365). A projeção parte do saldo
  realizado, soma entradas e subtrai saídas previstas por horizonte —
  contas atrasadas entram em todos, pois afetam o caixa imediato — e lista
  as atrasadas em aberto. Valores sempre em centavos. Com `DATABASE_URL`
  definida (o Docker Compose já injeta), as contas persistem no PostgreSQL
  e as migrations pendentes são aplicadas na subida da API; sem ela, o
  armazenamento é em memória, útil para desenvolver e testar sem banco.
- Cadastro e login: `POST /api/auth/register` (`companyName`, `name`,
  `email`, `password` com 8+ caracteres) cria a empresa, o usuário dono e
  as categorias padrão; `POST /api/auth/login` devolve um access token JWT
  (HS256, 15 minutos) com `sub`, `companyId` e `role`, mais um refresh
  token opaco de 30 dias. `POST /api/auth/refresh` rotaciona o refresh
  token (o antigo é revogado; reusar um já rotacionado revoga todas as
  sessões do usuário) e `POST /api/auth/logout` revoga a sessão. Só o
  hash SHA-256 do refresh token é guardado. Senhas são guardadas com hash
  scrypt, nunca em texto puro. Exige `JWT_SECRET` com pelo menos 32
  caracteres (o Docker Compose injeta um valor só de desenvolvimento);
  sem ele, os endpoints de autenticação respondem 503. As rotas de contas
  exigem `Authorization: Bearer <accessToken>`: a empresa vem do token
  (nunca do corpo da requisição), cada empresa só enxerga as próprias
  contas e conta de outra empresa responde 404. A tela web ainda não tem
  login (próxima etapa) e avisa que o acesso exige autenticação.
- O frontend faz proxy de `/api` para a API local durante o desenvolvimento.
- Sem Docker, dá para rodar só a API com `npm run dev:api`: sem
  `DATABASE_URL` ela usa armazenamento em memória (some ao reiniciar);
  apontando `DATABASE_URL` para um PostgreSQL qualquer, persiste de verdade.
- Variáveis locais opcionais estão em `.env.example` (valores só de
  desenvolvimento; nunca use em produção).

## Estrutura

```
apps/
  api/   # NestJS — API REST (prefixo /api)
  web/   # React + Vite + TypeScript
docker-compose.yml
```

## Scripts (na raiz)

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Frontend em modo desenvolvimento |
| `npm run dev:api` | API em modo desenvolvimento (watch) |
| `npm run build` | Build de produção da API e do frontend |
| `npm run lint` | ESLint em todo o monorepo |
| `npm test` | Testes unitários da API e do frontend |
| `npm run typecheck` | Checagem de tipos (TypeScript) |

## Roadmap

Veja [docs/ROADMAP.md](docs/ROADMAP.md) para as fases do projeto e [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para as decisões de arquitetura e o modelo de dados.

## Licença

MIT
