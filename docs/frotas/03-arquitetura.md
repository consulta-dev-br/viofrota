# 03 — Arquitetura, contratos e dados

## Decisões arquiteturais (ADR inicial)
Go em monólito modular, PostgreSQL como fonte de verdade, React/Next.js + PWA, S3 compatível para anexos, Docker, proxy Traefik/Nginx, REST/OpenAPI, OAuth/OIDC; Redis apenas se necessário para cache/rate limit, sem depender dele para durabilidade. PostGIS na fase telemetria. Prometheus/Grafana e OpenTelemetry. Monólito reduz operação inicial; extrair ingestão GPS e workers conforme volume medido. Não impor microsserviços antes de necessidade.

```mermaid
flowchart TD
  W[Web / PWA] --> API[API Go]
  C[ChatGPT MCP] --> API
  I[Integrações / WhatsApp] --> API
  API --> DB[(PostgreSQL)]
  API --> S3[(Object storage)]
  DB --> O[Outbox / agendador persistente]
  O --> Q[Workers / fila durável]
  Q --> R[Motor de regras]
  R --> DB
  R --> A[Executor autorizado]
  A --> N[Notificações / ocorrências]
  R -. análise opcional .-> AI[OpenAI API]
```

## Organização sugerida do repositório
`cmd/api`, `cmd/worker`, `cmd/mcp`; `internal/{identity,tenant,fleet,drivers,meter,fuel,maintenance,documents,finance,operations,tires,inventory,incidents,telemetry,automation,occurrences,notifications,billing,integrations,ai,audit}`; `migrations`, `api/openapi`, `web`, `deploy`, `test/{unit,integration,e2e,fixtures}`. Domínios expõem serviços/interfaces; nenhuma consulta SQL direta cruzando domínio fora dos read models definidos. Migrations forward-only com rollback operacional e backup; teste de upgrade em snapshot anonimizado.

## Modelo de dados
Todas entidades de cliente carregam tenant_id, UUID, timestamps UTC, versão otimista e, quando aplicável, created_by/updated_by. Chaves estrangeiras compostas (tenant_id,id) impedem relacionamento entre empresas. Índices tenant+data, tenant+status e chaves naturais únicas; unicidade de placa por tenant quando aplicável. Arquivos com namespace tenant e URL assinada curta.
| Entidades | Campos e relações principais |
|---|---|
| tenants, branches, users, memberships, roles, permissions, role_permissions | memberships une usuário e tenant; RBAC + escopo filial/centro/veículo |
| cost_centers, projects, vehicle_groups, suppliers | hierarquia, vigência e responsáveis |
| vehicles, vehicle_models, vehicle_assignments | modelo, propriedade, capacidade, status, vínculo condutor temporal |
| drivers, driver_credentials | credenciais, validade, categoria, termos; PII segregada |
| odometer_readings, meter_replacements | medidor, valor, fonte, timestamp efetivo, qualidade, baseline e motivo de correção |
| fuel_entries | ativo, condutor, leitura, combustível, volume, custo, cheio, posto, documento, external_id |
| maintenance_plans, maintenance_plan_items | periodicidade em km/tempo/horas, último serviço, regras fabricante |
| work_orders, work_order_items, work_order_status_history | orçamento, aprovação, execução, peça/mão de obra, garantia, datas e custos |
| documents, file_objects | tipo, titular, validade, classificação e chave do arquivo |
| expenses, expense_allocations, budgets, financial_periods | fonte única, centavos, competência, pagamento, rateios e versão de fechamento |
| reservations, trips, checklist_templates, checklist_template_versions, checklist_entries, checklist_answers | intervalo, atribuição, quilometragem, centro de custo, itens e evidências |
| tires, tire_movements, tire_inspections | posição, montagem, vida, medida, recapagem |
| violations, incidents, incident_status_history | ocorrência, prazos, responsável, custos e documentos |
| inventory_items, inventory_locations, stock_movements, purchase_requests | saldo derivado de movimentos, entradas, saídas, OS e aprovação |
| telemetry_devices, telemetry_events, geofences | origem, event_id, recebido/ocorrido, posição, qualidade; particionar por data quando necessário |
| subscriptions, billing_events, invoices | plano, período, contagem faturável, evento externo único |
| notifications, notification_deliveries, audit_logs | canal, destinatário, estado, tentativas, autor, antes/depois com redação de segredos |
| automation_templates, automations, automation_versions, automation_conditions, automation_schedules | configuração validada, versão ativa, vigência e próximo horário |
| automation_runs, automation_run_results, automation_actions, automation_action_runs, automation_escalations, automation_suppressions | execução, avaliação, evidência, tentativas, dedup, escalonamento e pausa |
| occurrences, occurrence_evidence, occurrence_comments, occurrence_assignments, occurrence_resolutions, approval_requests | ciclo completo, prazo, status, prova e autorização |
| domain_events, integration_sync_logs, ai_analysis_runs, ai_usage_logs, external_reference_prices | outbox, cursores, modelo/custo, preço/região/semana/fonte |

## Integridade e concorrência
- Dinheiro em centavos int64 ou numeric de precisão definida; volumes e distâncias decimal; timestamps RFC3339 UTC, agenda usa IANA do tenant. Sem float para lançamentos.
- `UNIQUE(tenant_id,source,external_id)` em importações; `UNIQUE(tenant_id,source_type,source_id,expense_type)` em despesas geradas; transação única para evento outbox.
- Reservas aprovadas/ativas: restrição de exclusão GiST em intervalo [início,fim) e veículo; validar status e motorista na mesma transação.
- Leitura retroativa não invalida automaticamente leituras posteriores: validar série temporal e recalcular snapshots; troca de medidor com offset auditado. Nunca limitar a seis dígitos.
- Estoque por movimentos imutáveis; bloquear saldo negativo quando política exigir; reversão compensatória.
- Row-Level Security como defesa adicional: contexto transacional por tenant, role sem BYPASSRLS, default deny, testes com pool e jobs. Não confiar em tenant_id fornecido pelo usuário ou modelo. Storage, cache, logs, exports e busca devem aplicar mesmo escopo.

## Contratos REST iniciais
`/v1/tenants/current`, `/vehicles`, `/drivers`, `/odometer-readings`, `/fuel-entries`, `/maintenance/plans`, `/work-orders`, `/documents`, `/expenses`, `/budgets`, `/reports/fleet`, `/reservations`, `/trips`, `/checklists`, `/tires`, `/violations`, `/incidents`, `/inventory`, `/telemetry`, `/automation-templates`, `/automations`, `/automations/{id}/preview`, `/automations/{id}/activate`, `/automations/{id}/pause`, `/automations/{id}/runs`, `/occurrences`, `/occurrences/{id}/resolve`, `/integrations/status`, `/subscriptions`. Coleções GET paginadas por cursor com limite máximo, filtros e timezone; POST cria, PATCH com If-Match; endpoints de transição explícitos. Upload: URL assinada, validação MIME/tamanho e scan antes de anexar. Resposta de erro `{code,message,field_errors,request_id}`. HTTP 401 sem auth, 403 sem permissão, 404 para objeto fora do escopo, 409 conflito/versão, 422 inválido, 429 rate limit. Idempotency-Key com hash do corpo; mesma chave e corpo retorna resultado anterior; corpo distinto gera 409. OpenAPI deve ser gerado/revisado no D1 e expandido por entrega; esta é a especificação de superfície, não uma API já publicada.

## Eventos
Envelope: event_id, type, schema_version, tenant_id, aggregate_id, occurred_at, correlation_id, payload mínimo. `vehicle.created`, `meter.recorded`, `fuel.recorded`, `expense.submitted`, `expense.approved`, `maintenance.completed`, `document.updated`, `reservation.created`, `trip.closed`, `checklist.completed`, `telemetry.received`, `occurrence.resolved`, `automation.activated`. Outbox transacional → entrega pelo menos uma vez → consumidores idempotentes; ordenar por agregado quando necessário. Sem PII desnecessária em filas/logs.

## Metas não funcionais propostas
API leitura p95 ≤500 ms e escrita p95 ≤800 ms sob 50 requisições/s em staging com 100 tenants/10 mil veículos (exceto upload/relatórios); 99,9% disponibilidade mensal após piloto; 99% dos jobs agendados iniciam até 5 min; 100% ações com trilha; RPO ≤15 min, RTO ≤4 h com restore testado; nenhum vazamento entre tenants; falha de IA não interrompe regras determinísticas. Validar capacidade antes de prometer SLA contratual. Definir limites de anexos, chamadas IA, exportações e retenção por plano.
