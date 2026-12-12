# 01 — Especificação funcional consolidada (PRD)

## Visão e objetivo
Gestão ativa, não apenas cadastro ou rastreamento. Responder: quanto custa cada veículo, como é usado, onde há risco/desperdício e quem resolverá. Transformar registros em verificações, ocorrências, tarefas e evidências de resolução. Público: serviços externos, energia solar, construção, agronegócio, provedores, distribuidoras, locadoras, pequenas transportadoras, segurança, órgãos públicos (contratação pública fora do MVP). Começar por frota leve/mista de 3–100 ativos; suportar máquinas, veículos pesados, motocicletas, implementos e elétricos progressivamente.

## Personas e responsabilidades
- Proprietário/administrador tenant: contrata, configura filiais, usuários, políticas e exportações.
- Gestor: veículos, motoristas, ocorrências, indicadores, agenda e regras.
- Motorista/operador: somente veículos atribuídos; lançamento, checklist, viagem, manutenção, documentos próprios e justificativas.
- Financeiro: despesas, conciliação, alçadas, orçamento, relatórios.
- Oficina/almoxarifado: OS, itens, estoque, disponibilidade; acesso limitado ao serviço.
- Auditor: leitura e trilha conforme escopo, sem alteração.
- Administrador SaaS: billing, suporte, flags e saúde; acesso excepcional aos dados com autorização e log.

## Requisitos funcionais rastreáveis
| ID | Módulo | Escopo e critérios mínimos | Entrega |
|---|---|---|---|
| RF01 | Tenant e usuários | Empresas, filiais, departamentos, centros de custo, grupos de ativos, RBAC por operação e escopo; convite, recuperação e revogação; usuário pode pertencer a vários tenants com seleção explícita | D1 |
| RF02 | Frota | Placa, RENAVAM, chassi, código, marca/modelo/versão/ano/cor, categoria, combustível, tanque, potência, carga, hodômetro/horímetro, propriedade, aquisição, residual, contratos, filial, centro de custo, fotos e dispositivo; ficha e histórico | D2 |
| RF03 | Condutores | Cadastro, CNH/categoria/vencimento, certificações, treinamentos, termos, vínculo fixo/temporário, histórico, ocorrências, despesas e autorização | D2 |
| RF04 | Medições | Leituras manuais, importadas e GPS com fonte, data, unidade e qualidade; correções auditadas e troca/virada de medidor | D2 |
| RF05 | Abastecimento | Veículo, condutor, posto, data/local, combustível, litros, preço, total, taxas, descontos, hodômetro, tanque cheio, comprovante; validações, histórico e conciliação | D2 |
| RF06 | Manutenção | Planos por modelo/ativo, tempo/km/horas (primeiro limite atingido), preventiva/corretiva, inspeção, orçamento, aprovação, OS, peças, mão de obra, garantia e tempo de parada; preditiva posterior | D2 |
| RF07 | Documentos | CRLV, IPVA, licenciamento, seguro, locação, inspeção, CNH, autorizações, cursos, exames aplicáveis e termos; anexos, validade, alertas 90/60/30/15/7/1 dias configuráveis; bloqueio administrativo somente por regra aprovada e evidência | D2 |
| RF08 | Financeiro | Despesas fixas/variáveis, caixa/competência, fornecedores, comprovantes, alçadas, rateio, categorias, projeto/cliente/contrato/obra, orçamento e custo por km; lançamento único por origem | D3 |
| RF09 | Dashboard | Disponibilidade, custo, consumo, km, pendências, orçamento e filtros por período, filial, modelo, veículo, motorista e centro de custo; exportação CSV/PDF futura | D3 |
| RF10 | Motor de regras | Agenda/evento, condições, frequência, escopo, evidência, ações, cooldown, escalonamento, resolução, versão, simulação, logs, ativação aprovada | D1/D3 |
| RF11 | Central de ocorrências | Classificar por urgência, segurança, impacto e qualidade; atribuir prazo, comentar, anexar, reabrir, encerrar mediante evidência, escalonar; não duplicar | D3 |
| RF12 | Portal motorista | PWA responsiva, fotos, captura de dados, pendências próprias, fila offline e sincronização; sem exigir app nativo | D3/D5 |
| RF13 | Billing | Assinatura, veículos faturáveis, período, cobrança proporcional conforme contrato, histórico, cancelamento, exportação; gateway opcional no piloto | D3 |
| RF14 | Reservas | Calendário, solicitação, aprovação, destino, projeto, retirada/devolução, termos e atraso; impedir sobreposição concorrente | D5 |
| RF15 | Viagens | Origem/destino, horários, paradas, finalidade, km inicial/final, responsável, despesas e evidências; custo por atividade | D5 |
| RF16 | Checklist | Templates versionados por categoria, itens OK/falha/N/A, fotos, assinatura quando aplicável, gravidade e comparação antes/depois; falha crítica impede nova retirada conforme política | D5 |
| RF17 | Pneus | Número de fogo/série, marca, dimensão, eixo/posição, sulco, pressão, km, montagem, recapagem, estoque, descarte e custo/km | D6 |
| RF18 | Multas | Órgão, data, local, condutor, valor, prazos de indicação/recurso/pagamento, documentos, reincidência, ressarcimento conforme política | D6 |
| RF19 | Sinistros | Ocorrência, envolvidos, fotos, BO, terceiros, seguradora, franquia, reparos, prazos, indisponibilidade | D6 |
| RF20 | Estoque | Peças, depósitos, mínimo, entradas/saídas, inventário, transferência, fornecedores, compras, aplicação em OS, custo | D6 |
| RF21 | Telemetria | Adaptadores GPS, posição e histórico, geofence, velocidade, ignição, ociosidade, condução, falhas, horímetro, temperatura e carga bateria; qualidade/frescor | D7 |
| RF22 | IA | OCR, áudio/texto, análises de anomalias, resumos, projeções, renovação e explicações; evidências e incerteza | D4/D7 |
| RF23 | MCP | Consultar dados e criar rascunhos de ações/automações por linguagem natural; validação e confirmação | D4 |
| RF24 | Comunicação | In-app, e-mail, WhatsApp autorizado, push e webhooks; destinatários, quiet hours, consentimento e status de entrega | D3/D5 |
| RF25 | Integrações | ANP, cartões, ERP, documentos fiscais autorizados, mapas, pedágio, pagamento, rastreadores; importação/exportação e API pública | D3/D6/D7 |
| RF26 | Administração SaaS | Tenants, planos, flags, consumo, suporte, onboarding, auditoria, monitoramento, white-label opcional | D1/D3/D7 |
| RF27 | Renovação/TCO | Comparar adquirir, manter, alugar, vender; projeção com cenário, residual e premissas; sem compra automática | D7 |
| RF28 | Relatórios automáticos | Diário, semanal, mensal, trimestral; síntese executiva com dados de origem e separação de economia potencial/comprovada | D3/D4 |

## Fluxos de ponta a ponta
1. Onboarding: criar empresa → importar CSV de ativos e condutores com prévia/erros por linha → informar medição e documentos → selecionar pacotes → simular → aprovar → ativar → configurar responsáveis → receber primeiro resumo.
2. Abastecimento: selecionar ativo autorizado → coletar km, litros, preço e comprovante → validar consistência → salvar lançamento único → gerar despesa vinculada → emitir evento → avaliar anomalias → gestor revisa evidência.
3. Manutenção: detectar limite → ocorrência → solicitação/diagnóstico → orçamento → aprovação → OS → execução → conferência → atualização do último serviço e próximo limite → liberação autorizada → resolução.
4. Reserva: solicitar → checar simultaneidade, motorista e documentos → aprovar → checklist inicial → retirada → viagem → devolução/checklist → despesas → encerrar.
5. Ocorrência: detectada → aberta → atribuída → em análise → em execução → aguardando evidência → resolvida/descartada com justificativa; reabrir se condição voltar. Suspensão possui validade e motivo.
6. Sinistro: registrar em segurança → coletar dados → acompanhar seguradora/reparo → atualizar indisponibilidade → fechar com custos e evidência.

## Estados e validações
Ativo: disponível, reservado (janela temporal), em operação, manutenção, bloqueado, sinistrado, inativo, vendido/devolvido. Separar status patrimonial de disponibilidade para evitar conflitos. Proibir operações conflitantes com bloqueio administrativo ou manutenção. Não bloquear fisicamente veículo. Guardar data efetiva e data de registro. OS: rascunho, aguardando aprovação, aprovada, em execução, aguardando conferência, concluída, cancelada. Despesas: rascunho, submetida, aprovada, rejeitada, liquidada, estornada. Alterações após fechamento via ajuste/estorno, nunca sobrescrever histórico. Exclusões lógicas quando retenção permitir.

## Métricas e regras financeiras
- km/L = distância entre abastecimentos completos / soma de litros após início até fechamento (inclui parciais). Excluir primeiro cheio; não inferir consumo de períodos sem ciclos válidos. L/100 km = 100 / km/L; máquinas L/h; elétricos kWh/100 km. Não comparar categorias não equivalentes.
- Custo/km = custos atribuídos ao período / km válidos do mesmo período. Denominador zero → indisponível, nunca zero artificial. Custo combustível/km usa consumo ou custo de abastecimento com rótulo correto.
- Disponibilidade = horas aptas / horas planejadas; utilização = horas usadas / horas aptas; não sobrepor intervalos; indisponibilidade = horas não aptas / planejadas. Sem planejamento → indicador indisponível.
- MTBF = horas operacionais / falhas; MTTR = horas de reparo / reparos. Sem eventos → não aplicável. Aderência preventiva = serviços no prazo / serviços previstos. Sinistros por 100 mil km (ou outra exposição explícita).
- TCO econômico = aquisição + custos de propriedade/operação + juros/encargos − residual; visão de competência usa depreciação sem somar aquisição integral novamente; visão caixa separa principal, juros e aquisição. Não somar principal financiado e aquisição paga pelo financiamento. Locação é alternativa à compra, não custo duplicado.
- Rateio em centavos com soma igual ao valor original. Arredondar BRL apenas nas fronteiras de lançamento/relatório. Fechamento mensal congelado com ajuste auditado.
- Economia comprovada: baseline comparável, intervenção, período pós, ajuste por km/preço/mix, evidência e validação humana. Potencial é estimativa, não resultado.

## Navegação
Visão geral; Central de inteligência; Automações (biblioteca, minhas regras, execuções, falhas); Veículos; Motoristas; Operações (reservas, viagens, checklists); Abastecimentos; Manutenção (OS, planos, pneus); Financeiro (despesas, rateios, orçamento, custos); Documentos; Multas e sinistros; Estoque e fornecedores; Rastreamento; Relatórios; Assistente IA; Configurações e integrações. Portal motorista: meu veículo, abastecer, checklist, viagem, despesa, manutenção, ocorrência, reserva, documentos.

## Requisitos de experiência
Interface PT-BR, BRL, formatos locais; acessibilidade teclado e contraste; mobile primeiro para motorista; filtros salvos, busca e ações em lote; exportação com permissão; formulários curtos e pré-preenchimento; erros recuperáveis; indicação da última sincronização; não esconder dado faltante como zero. Importação em lote com staging, validação e rollback. Exibir sempre fontes dos indicadores.

## Limites de produto
Sem TMS completo, roteirização otimizada ou gestão de fretes no MVP; sem hardware próprio; sem integração universal garantida; sem decisões disciplinares/financeiras autônomas. Vendas e administração pública exigem validação comercial/jurídica específica.
