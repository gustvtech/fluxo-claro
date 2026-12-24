# Roadmap — FluxoClaro

## Fase 0 — Fundação
- [x] Definir problema, escopo e arquitetura inicial
- [x] Scaffold do monorepo (api + web) com Docker Compose
- [x] CI no GitHub Actions (lint, testes, build)

## Fase 1 — MVP financeiro
- [ ] Modelo de dados e migrations (empresas, usuários, contas, categorias)
- [x] CRUD de contas a pagar/receber com baixa e histórico (armazenamento em memória; persistência junto das migrations)
- [x] Tela de fluxo de caixa com projeção 30/60/90 dias (endpoint `GET /api/accounts/cash-flow`, atrasadas destacadas)
- [ ] Autenticação JWT com refresh token

## Fase 2 — Alertas e importação
- [ ] Alertas de vencimento e atraso (e-mail)
- [ ] Importação CSV com prévia e deduplicação
- [ ] Relatórios por categoria/período com exportação CSV

## Fase 3 — Polimento
- [ ] Testes de integração da API e testes de componentes
- [ ] Deploy de demonstração com dados fictícios
- [ ] Documentação de uso com capturas de tela
