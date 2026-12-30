# Roadmap — FluxoClaro

## Fase 0 — Fundação
- [x] Definir problema, escopo e arquitetura inicial
- [x] Scaffold do monorepo (api + web) com Docker Compose
- [x] CI no GitHub Actions (lint, testes, build)

## Fase 1 — MVP financeiro
- [x] Modelo de dados e migrations das contas (`account_entries` + `settlements`, persistência PostgreSQL com `DATABASE_URL`; empresas/usuários/categorias entram com a autenticação)
- [x] Modelo de dados de empresas, usuários e categorias (multi-tenant; migration `0002`, cadastro cria empresa + dono + categorias padrão)
- [x] CRUD de contas a pagar/receber com baixa e histórico (persistência PostgreSQL; memória sem `DATABASE_URL`)
- [x] Tela de fluxo de caixa com projeção 30/60/90 dias (endpoint `GET /api/accounts/cash-flow`, atrasadas destacadas)
- [x] Autenticação JWT com refresh token (cadastro/login, access token de 15 min, refresh de 30 dias com rotação, detecção de reuso e logout; rotas de contas protegidas por guard JWT e escopadas por `company_id` do token)
- [ ] Tela de login no frontend e `category_id` nas contas (ligar cada conta a uma categoria da empresa)

## Fase 2 — Alertas e importação
- [ ] Alertas de vencimento e atraso (e-mail)
- [ ] Importação CSV com prévia e deduplicação
- [ ] Relatórios por categoria/período com exportação CSV

## Fase 3 — Polimento
- [ ] Testes de integração da API e testes de componentes
- [ ] Deploy de demonstração com dados fictícios
- [ ] Documentação de uso com capturas de tela
