# 07 — Estratégia de testes e homologação

## Ambientes e dados
Local (fixtures), CI isolado (PostgreSQL real descartável, mock externo), staging (configuração semelhante à produção com dados sintéticos), sandbox de fornecedor, piloto autorizado e produção monitorada. Nunca usar credenciais ou PII reais em fixtures. Relógio fixo 12/12/2026 07h America/Bahia para cenários. IDs fictícios; dois tenants A/B, 5 veículos, condutores e registros distintos, dados incompletos e desatualizados intencionalmente.

## Pirâmide e execução
- Unitário: regras puras, unidades, moeda, datas, transições, DSL, classificação de qualidade; `go test ./...`, race detector, fuzz em parsers e limites. Meta ≥80% cobertura de domínios críticos, 100% branches de autorização/regra crítica conforme matriz (cobertura não substitui assertivas).
- Integração: DB/RLS/transações, migrations, outbox/leases, storage, webhooks e adapters; Testcontainers ou serviços Compose. Simular kill/restart de worker entre efeitos, entrega duplicada, timeout e callback fora de ordem.
- Contrato: OpenAPI/schema, compatibilidade de versões, MCP input/output, OAuth, assinatura webhook, mocks de ANP/cartão/WhatsApp/GPS. Não considerar mock prova de integração real.
- E2E: Playwright em desktop/mobile; fluxos completos do PRD; testar teclado, contraste, erro e offline; usuários com roles e tenants distintos.
- Segurança: IDOR/BOLA, elevação de privilégio, RLS com pooling, JWT expirado/revogado/audience errado, CSRF/XSS/SQLi, upload malicioso, SSRF em URLs, brute force, segredo/log, cache/export, prompt injection, aprovação replay/alterada e acesso de suporte. SAST/dependency scan e DAST autorizado em staging.
- Carga: 100 tenants ×100 ativos, 50 req/s durante 30 min, p95 conforme arquitetura, erros <1% sem contar 4xx esperados; 10 mil verificações no mesmo slot, medir 99% início ≤5 min; stress/soak 4h, telemetria com volume parametrizado por integração. Ajustar hardware e registrar especificação.
- Recuperação: matar API/worker, DB indisponível, restore em ambiente separado, medir RPO/RTO, verificar checksums e reconciliação; testar entrega duplicada de eventos, DLQ e replay autorizado.
- UAT: PO/gestores/motoristas executam jornadas, assinam aceite. Comparar ledger e planilha independente. Verificar facilidade e métricas piloto.

## Matriz de casos
`catalogos/testes.csv` contém três cenários de especificação por cada A001–A120 (positivo, negativo/limite, qualidade/dedup) e casos transversais. Todos começam PENDENTE; os casos de referência em `simulacao/` têm execução separada. Cada implementação deve concretizar as entradas de cada caso com fixture e assertivas específicas; não aprovar por leitura do CSV. Registrar ambiente, versão, dados, passos, resultado esperado/obtido, evidência e defeito. Prioridade P0 = isolamento, efeitos indevidos, corrupção/segurança; P1 = fluxo central ou cálculo incorreto; P2 = demais.

## Cenários de referência com valores esperados
| ID | Entrada / passos | Resultado esperado |
|---|---|---|
| S01 | A: 1.000 km cheio; parcial 20 L; 1.500 km cheio 30 L | 10 km/L, 10 L/100km; primeiro cheio não entra |
| S02 | Baseline 8 L/100km; atual 10; 3 ciclos, 300 km | A001 +25%, matched; se 9,6 exatamente +20%, não disparar |
| S03 | 1 ciclo ou 299 km | insufficient_data, sem acusação |
| S04 | Tanque 55 L, lançamento 72 L | A002 ocorrência; 55 L exatos sem alerta |
| S05 | R$280, 45 L | preço exibido R$6,22/L; total não recalculado por preço arredondado |
| S06 | leitura 1.000.020 após 999.900 | válida; 120 km; regressão sem troca inválida |
| S07 | R$82.450 e 58.063 km | R$1,42/km; zero km → nulo |
| S08 | R$100 rateado em 3 partes | soma R$100,00 (33,34/33,33/33,33) |
| S09 | Vencimento 19/12 e data 12/12 | 7 dias; alerta; data vencida não entra na regra próximo |
| S10 | OS plano por km ou data; um limite atingido | preventiva devida; não esperar ambos |
| S11 | A e B com mesmo ID local | acesso A não retorna B; aprovação A não autoriza B |
| S12 | Mesmo evento e regra 2 vezes | uma ocorrência, uma ação; nova ocorrência só após resolução e recorrência válida |
| S13 | dry_run com match | mostra achado, 0 ocorrências/0 mensagens reais |
| S14 | duas reservas [10h,11h) e [11h,12h) | permitidas; [10h30,11h30) rejeitada |
| S15 | IA indisponível | verificação determinística e boletim mínimo continuam |
| S16 | confirmação ausente, expirada, parâmetros mudaram ou token replay | rejeitar ativação; nenhum efeito |

## Simulação de ponta a ponta (a implementar no produto)
1. Criar A/B e usuários gestor/motorista/financeiro, importar fixture; verificar que B não aparece para A.
2. Registrar S01–S06, anexos, evento repetido e despesas; comparar total e razão de consumo.
3. Criar planos e documentos S09–S10; executar relógio agendado; verificar central, prazo, responsável e notificação fake.
4. Executar preview A001, confirmar e ativar; matar worker antes/depois de envio fake, reiniciar, confirmar dedup/retry.
5. Encaminhar ocorrência, vencer SLA, responder com evidência, concluir e reexecutar; verificar histórico e não duplicidade.
6. Fechar financeiro, alterar por ajuste, exportar e reconciliar; rodar relatório sem IA e com mock IA.
7. Via MCP, consultar, simular e negar/autorizar ativação; testar OAuth revogação e prompt injection; via WhatsApp sandbox, enviar cupom e repetir webhook.
8. Executar reserva/checklist offline, sincronizar duas vezes e testar conflito; replay GPS fora de ordem e ausência de sinal.

## Critérios de aprovação
Todos P0/P1 aplicáveis passam; nenhum defeito crítico/alto aberto; 100% testes de isolamento e efeitos indevidos passam; 30 MVP em D3 e 120 em D7 conforme disponibilidade de dados; regras bloqueadas declaradas e não vendidas como prontas. Testes reais de fornecedores só passam com sandbox/ambiente autorizado e evidências. Evidência: relatório CI, logs, screenshot, request IDs, resultado de DB/ledger anonimizado. QA mantém status e PO assina gate. Simulação Python incluída não substitui validação Go, DB, MCP, WhatsApp ou carga.
