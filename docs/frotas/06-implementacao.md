# 06 — Plano de implementação e entregas parciais

Estimativa inicial em 24 semanas para equipe pequena dedicada (2 backend, 1 frontend, 1 QA/DevOps compartilhado, 1 PO); não é compromisso contratual. Reestimar após D0 e a cada gate. Paralelizar somente dependências resolvidas. Backlog detalhado em CSV.

| Entrega | Semanas | Resultado demonstrável | Gate de aceite |
|---|---|---|---|
| D0 | 1–2 | Descoberta, protótipos, ADR, dados pilotos, métricas baseline | PO aprova escopo, amostra, políticas, prioridades e risco; 2 pilotos identificados |
| D1 | 3–5 | Infra, CI, login, tenants, RBAC, outbox, worker, agenda, regra demo, admin básico | Dois tenants isolados; job sobrevive restart; preview sem efeitos; migração/restore em staging |
| D2 | 6–8 | Cadastros, importação, leituras, abastecimento, OS, documentos | Lançamento com evidência; histórico; cálculos de ciclo; manutenção e documento próximos; dados reconciliados |
| D3 | 9–12 | MVP comercial: financeiro, central, PWA básico, 30 automações, notificações, billing e dashboard | 30/30 regras testadas, ciclo de ocorrência completo, exportação e faturamento simulado; piloto sem hardware |
| D4 | 13–15 | MCP, assistente IA, OCR, relatórios e criação conversacional | Consultas autorizadas; draft→preview→approve→activate; teste de injeção/revogação; fallback sem IA |
| D5 | 16–18 | Reservas, viagens, checklist, WhatsApp, offline e comunicação bidirecional | Concorrência, sincronização e webhook idempotente; captura de comprovante e encerramento de pendência |
| D6 | 19–21 | Pneus, estoque, multas, sinistros e expansão de regras | Histórico e saldo reconciliados; prazos com fontes; regras habilitadas conforme dados |
| D7 | 22–24 | Telemetria, TCO, IA avançada, catálogo 120, hardening e piloto de expansão | 120 regras implementadas/testadas ou formalmente bloqueadas por integração; carga, restore, segurança, UAT; go/no-go |

## Sequência de implementação por entrega
### D0 — definição
- PO entrevista gestores/motoristas, documenta fluxo real, amostra e baseline; define políticas de acesso e bloqueio administrativo, privacidade, faturamento, SLA e critérios de aceite.
- UX prototipa cadastro/importação, abastecimento mobile, central, construtor de regra, relatório e WhatsApp. Validar pelo menos 5 sessões; registrar tempo e dificuldades.
- Tech lead aprova ADR, modelo de dados, contratos, estratégia de migração, limites, integrações e ambientes; QA vincula RF e regras aos testes.
### D1 — fundação
- Criar repo, Go modules, web, Compose de desenvolvimento, PostgreSQL, storage, migrations e seed sintético; CI com lint, unit, integração, build e scanner.
- Criar autenticação, membership, RBAC por escopo, RLS e auditoria; teste negativo de API/DB/arquivo/cache entre tenants.
- Implementar outbox, fila persistente, leases, retries, DLQ, clock injetável, cron/timezone, dedup, métrica de execução, dry run e versão. Demo: regra sem dado sensível gera ocorrência de teste.
- Configurar staging, secrets, logs redigidos, health/readiness, backup e restore. Aprovar gate D1 antes de dados reais.
### D2 — operações fundamentais
- Importador com preview, validação e rollback; cadastro e histórico de veículos/condutores, atribuição e leitura, correção e troca de medidor.
- Abastecimento com anexos e ciclo cheio/parcial, idempotência e fonte; gerar evento e vincular despesa futura.
- Planos preventivos e OS com aprovação, estados, garantia, prazo e atualização de próximos limites. Documentos com validade e regras configuráveis.
- Testar unidades, fronteiras, datas civis, registros fora de ordem, odômetro >1 milhão e concorrência. Demo com dois tenants e 5 ativos.
### D3 — MVP
- Ledger de despesas, rateio, caixa/competência, alçadas, orçamento, centro custo/projeto; relatórios agregados e reconciliação.
- Implementar 30 regras MVP por ordem: métricas/qualidade → condições → ação → resolução. ANP com fallback de ausência e referência datada. Tela de pacotes e simulação.
- Central de ocorrências, responsável, SLA, lembrete, escalonamento, encerramento; in-app/e-mail e relatório diário/semanal/mensal; PWA básico, billing e exportação. Piloto restrito por feature flags.
- UAT, baseline, monitorar 2 semanas; exigir correção P0/P1 antes de expansão. Se integração indisponível, usar fonte manual documentada ou bloquear regra, não falsificar resultado.
### D4 — ChatGPT/IA
- Integrar servidor MCP, OAuth, tools read e write/draft; validar autorização em serviço. Implementar approval token e simulação.
- Assistant API, schema de saída, OCR com confirmação, logs/custos, fallback; prompt de segurança e testes de injeção. Testar app custom; preparar submissão (aprovação externa não é gate interno).
### D5 — experiência operacional
- Reservas com exclusão concorrente, viagens, checklists versionados, fotos, bloqueios administrativos, offline e sincronização.
- WhatsApp autorizado, templates, webhook assinado, dedup, identidade, prévia e confirmação, registro de resposta, opt-out e fallback. Teste de entrega em sandbox antes de mensagem real.
### D6 — módulos complementares
- Pneus e movimentos; estoque com saldo e OS; multas/sinistros com prazos e responsáveis; adaptadores para cartões/ERP/documentos autorizados. Simular importação e reconciliação. Adicionar regras e testar uma a uma.
### D7 — expansão
- Adaptador GPS com eventos fora de ordem, posição, qualidade, geofence, ignição, velocidade e falhas. Testar com replay sintético antes de hardware. PostGIS e retenção.
- TCO e cenários de renovação, análise de anomalias combinadas e relatórios. Completar catálogo; regras sem integração válida permanecem bloqueadas, não ativas.
- Teste de carga, segurança, recuperação, acessibilidade, custos IA, piloto e prontidão comercial. Documentar riscos residuais e decisão go/no-go.

## Governança e evidências
Cada PR: review por outro dev, testes CI, migração revisada, sem segredo, traceabilidade RF/A/teste. Cada sprint: planejamento, demonstração, revisão de métricas, retro, atualização do backlog. Definition of Done: requisito/critério cumprido, testes unit/integration/E2E relevantes, documentação e observabilidade, autorização e segurança, acessibilidade básica, staging demonstrado, evidência linkada e PO/QA aprovam. Status: Backlog → Ready → Doing → Review → QA → Accepted/Blocked. Nunca declarar concluído só porque código compilou.

## Metas propostas para piloto
- 2 tenants, ≥20 ativos somados, 30 dias de baseline e 30 dias de acompanhamento; ≥85% motoristas ativos semanalmente; ≥90% abastecimentos completos; ≥95% custos com centro de custo quando exigido; ≥90% preventiva no prazo; ≥90% críticas tratadas no SLA; mediana lançamento ≤60s; 0 vazamento e 0 divergência financeira na reconciliação. Sem promessa de economia; medir resultado ajustado. Métrica de alerta: amostra revisada ≥30, precisão ≥80% para regras de anomalia (não medir ausência de dados como falso negativo automaticamente). PO revisa se amostra inviável.

## Gate e entrega do pacote de release
Anexar versão/commit, changelog, migrações, comandos de deploy/rollback, resultados de CI, matriz de testes preenchida, vídeo/demo, métricas e riscos, aprovação QA/PO/tech lead. P0/P1 abertos ou vazamento/erro financeiro bloqueiam produção. P2 aceito com responsável, prazo e workaround. Produção progressiva: feature flag, tenant piloto, canário, monitoramento e expansão. Cancelamento de release por erro grave, latência excessiva ou corrupção; acionar rollback e reconciliar eventos, sem desfazer transações já externas cegamente.
