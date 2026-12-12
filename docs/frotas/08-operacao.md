# 08 — Implantação, operação e governança

## Infra e pipeline
Ambientes separados; IaC para rede privada, TLS, DB gerenciado ou operação equivalente, storage privado, backups criptografados, API/worker/MCP em containers não-root, imagens versionadas e escaneadas, secrets via cofre; não inserir chave OpenAI ou OAuth no bundle web. CI: lint → unit/race → integração/contrato → build → scan → staging → smoke/E2E → aceite → deploy canário. Migrations compatíveis com versão anterior (expand/contract), backup antes de alteração destrutiva. Logs estruturados com request_id e tenant pseudonimizado; métricas por módulo e alerta por fila, erro, latência, último sucesso e custo IA.

## Runbook
| Incidente | Ação imediata | Recuperação/validação |
|---|---|---|
| Worker parado | Pausar efeitos externos se necessário, verificar health/lease/fila | Reiniciar, recuperar jobs e conciliar dedup; medir atraso |
| WhatsApp/API externo falha | Circuit breaker, reter fila, marcar canal indisponível | Retry com política; fallback autorizado; conciliar status antes de reenvio |
| IA indisponível | Fallback determinístico; preservar regras | Revisar limites/erros e reativar gradualmente |
| Integração GPS atrasada | Indicar dado antigo, abrir incidente | Reimportar por cursor e dedup; não inferir uso zero |
| Vazamento suspeito | Revogar tokens, isolar tenant/serviço, preservar logs | Resposta a incidente e comunicação conforme avaliação legal; corrigir e retestar |
| Divergência financeira | Suspender fechamento/faturamento afetado | Reconciliar por origem, emitir ajuste/estorno auditado |
| DB indisponível | Ativar contingência e alertar | Restore/PITR, validar RPO/RTO e integridade, liberar gradualmente |
| Regra incorreta | Pausar versão, identificar ocorrências/ações afetadas | Corrigir versão, simular, aprovar; marcar falsos alertas sem apagar história |

## LGPD e políticas
Mapear controlador/operador, finalidades e bases legais por tratamento (localização, documentos, jornada, dados de condutor), minimizar, restringir acesso, informar titulares e permitir direitos conforme aplicável. Retenção por categoria e contrato; excluir/anonimizar quando devido e preservar obrigações legais. Revisar transferências internacionais, fornecedores/DPAs, política de privacidade, avaliação de impacto para telemetria e monitoramento laboral. Não usar IA para sanção automática; revisão humana. Registrar incidentes e prazos com jurídico. Termos e regras de mensageria e integrações devem ser revisados antes de produção.

## Onboarding e operação diária
Empresa → filiais → veículos/motoristas → importação e validação → metas/orçamento → pacotes → dry run → aprovação → destinatários → teste de mensagem → primeiro relatório. Gestor: central diária, críticas e dados faltantes; financeiro: conciliação semanal e fechamento mensal; oficina: OS e manutenção; admin: saúde de integrações e jobs. Treinar por persona com vídeo curto e guia de 1 página. Suporte com protocolo, SLA por severidade, status e resolução; acesso excepcional auditado.

## Pilotagem e release
Selecionar dois clientes, contrato piloto, consentimento/segurança e responsável; baseline, metas, coleta de feedback semanal e correções. Medir qualidade dos dados e capacidade do gestor de interpretar alertas. Faturamento apenas com contrato aprovado e ambiente real testado. Estratégia de expansão por flags e tenant; rollback com revisão de eventos e sem perda de registros. Revisão mensal de custo IA/mensagens, retenção, vulnerabilidades, restauração e capacidade. Registrar versão da regra, histórico e impacto das mudanças.
