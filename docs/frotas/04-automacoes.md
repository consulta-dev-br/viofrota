# 04 — Motor de automações e central de inteligência

A biblioteca contém 120 modelos em `catalogos/automacoes.csv` e JSON, dos quais 30 são MVP. Os parâmetros são sugestões; não ativar regras sem fonte de dados, escopo, responsáveis, validação e autorização. Os CSVs são especificações humanas, não scripts SQL nem código executável.

## Cadastro no SaaS
Nome, descrição, categoria, template e versão, escopo por empresa/filial/grupo/veículo, gatilho (cron, intervalo, evento, deadline, inactivity, webhook, manual ou composto), fuso, período, métricas, operadores, condições AND/OR, mínimo de amostras, qualidade/frescor, ações, canal, destinatário, responsável, severidade, prazo, escalonamento, dedup/cooldown, critério de encerramento, confirmação, estado e histórico. Usar catálogo de métricas tipadas (unidade, domínio, consulta parametrizada e regra de qualidade), nunca aceitar SQL, código ou prompt como condição arbitrária.

## Configuração guiada
1. Selecionar pacote ou digitar objetivo em linguagem natural; 2. Escolher escopo; 3. Escolher quando verificar; 4. Parametrizar condição e referência; 5. Escolher ações e responsáveis; 6. Simular com janela histórica e mostrar número de alertas, exemplos e dados insuficientes; 7. Revisar impacto e confirmar; 8. Ativar versão imutável; 9. Monitorar execuções, pausar e corrigir parâmetros por nova versão.

## Semântica de execução
- Estado da regra: draft, pending_approval, active, paused, archived. Executar somente versão ativa no horário; jobs existentes devem rever autorização/status antes de efeitos.
- Estado de avaliação: matched, not_matched, insufficient_data, error. Ausência de dado não é normalidade. Regra de ausência é explícita e distingue falta de integração de ausência de evento.
- Job: pending, leased, running, succeeded, failed, dead_letter, cancelled. Chave única tenant+regra+versão+janela/evento. Lease com heartbeat e vencimento; retry exponencial com jitter; limite e DLQ. PostgreSQL com `FOR UPDATE SKIP LOCKED`; agendador calcula próxima execução persistida.
- Outbox na mesma transação do lançamento; eventos ao menos uma vez. Dedup de ocorrência aberta por tenant+template+entidade+tipo; não recriar ocorrência a cada execução. Repetir lembrete só após cooldown e política. Eventos fora de ordem exigem recalcular janela e ignorar dados obsoletos quando aplicável.
- Ações permitidas: abrir ocorrência/tarefa/rascunho OS; notificar; pedir justificativa/documento; escalonar; relatório; solicitar aprovação; restringir NOVA atribuição administrativa apenas com política e condição comprovada. Sem pagamento, punição, compra ou bloqueio físico autônomo. Entrega de mensagem com idempotência do provedor quando disponível; resultado desconhecido exige conciliação, não reenvio cego.
- `dry_run`: leitura histórica, nenhuma escrita operacional, mensagem ou cobrança; log técnico separado. Simular utilizando relógio injetável. Alertar sobre volume excessivo e regras conflitantes. Registrar contagem de analisados, matched, insufficient, errors, ações, duração e versão.
- Agenda usa timezone IANA; datas locais de documentos são datas civis; instantes UTC. Definir política para horário inexistente/duplicado em DST; execução uma vez por slot lógico. Recuperar slots perdidos com janela máxima de catch-up; agregar boletins atrasados, não inundar destinatários.
- Escalonar ao superior após prazo, somente se não resolvida; resolução requer evidência ou justificativa. Pausa de alertas tem expiração, sem apagar ocorrência. Prioridade por segurança/urgência, custo e confiança; não acusar fraude.

## Pacotes e frequência
Combustível 15, manutenção 15, pneus 10, documentação 12, motoristas 10, utilização 10, checklist 8, financeiro 15, multas/sinistros 8, telemetria 8, qualidade 5, inteligência gerencial 4. Sugerir habilitação de combustível, manutenção, documentos, finanças, qualidade e boletins no onboarding, mas começar pelos 30 marcados MVP. Telemetria, pneus, multas e APIs externas só após conexão e teste de dados. Definir quiet hours, canais e destinatários; alertas críticos podem seguir política especial aprovada.

## Exemplo de execução e encerramento
A001: a cada dia 07h, comparar L/100 km dos últimos 7 dias a 30 dias anteriores sem sobreposição, ≥3 ciclos e ≥300 km, condições comparáveis. Desvio >20% → ocorrência e notificação ao gestor; cooldown 24h, escalonamento 48h. Se 8 L/100 km histórico e 10 atuais, +25%; investigar. Se 1 ciclo, insufficient_data. IA opcional explica, nunca calcula o indicador oficial ou prova fraude. Encerrar após revisão documentada, reabrir se recidiva. Contrato JSON em `contratos/` é exemplo de versão inicial, não representa toda a DSL futura.

## Tela central
Cards de verificações, ocorrências abertas, impacto potencial, automações ativas. Filtros por severidade, escopo, prazo, responsável e fonte. Cada card apresenta evidências, indicador, baseline, confiança, estimativa e ação; histórico de alterações, mensagens, comentários, aprovação e encerramento. Exportação e filtros salvos. Exemplo fictício: 1.248 verificações, 12 ocorrências, 38 regras ativas, R$2.840 potenciais; não usar como dados de produção.

## Aceite de cada modelo
A matriz inclui três testes por regra: condição positiva, negativa/limite e falta de dados/duplicidade. Adicionar teste de escopo, qualidade, efeito e resolução em implementação. Nenhum modelo pode ser marcado concluído sem executor tipado, fixture, testes, simulação histórica e aprovação de ativação. Regras determinísticas independem de IA.
