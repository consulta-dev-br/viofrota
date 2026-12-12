# 02 — Pesquisa, dores e estratégia comercial
Consulta exploratória em 12/12/2026. Não é pesquisa amostral representativa; fontes comerciais têm interesse próprio e avaliações são autoselecionadas. Prioridades são hipóteses de produto.

## Evidências e implicações
| Fonte | Evidência resumida | Decisão de produto |
|---|---|---|
| [Prolog, desafios dos gestores](https://www.prologapp.com/blog/desafios-dos-gestores-de-frota/) (02/10/2023) | Pressão de custos, disponibilidade, condutores, riscos e integração | RF02–11, RF21; automatizar manutenção e auditoria |
| [Cobli, gestão de frotas](https://www.cobli.co/blog/gestao-de-frota/) (2026) | Informação manual dispersa; dificuldade de aferir desperdício e confiança no dado | RF04, RF05, RF11, RF12; fontes, rastreabilidade e coleta simples |
| [Cobli, desafios](https://www.cobli.co/blog/desafios-gestao-frotas/) (2026) | Atrasos de reparos, peças e integração de telemetria | RF06, RF20, RF21; alertas e monitoramento de conectores |
| [G2, Fleetio](https://www.g2.com/products/fleetio/reviews) (consulta 12/12/2026) | Avaliações solicitam relatórios mais flexíveis, ações em lote e integrações; uma avaliação de novembro relata exportar Excel para visões multi-site | RF09, RF25; exportação, filtros e onboarding |
| [Reclame Aqui, Cobli](https://www.reclameaqui.com.br/empresa/cobli/) | Reputação 8,2/10, 15 reclamações, 90% resolvidas, período 01/06–30/11/2026; não indica falha generalizada | SLA de suporte, transparência, histórico de resolução |
| [ANP, levantamento semanal](https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/levantamento-de-precos-de-combustiveis-ultimas-semanas-pesquisadas) | Série semanal por município e posto pesquisado | A003/A015: referência contextual, não teto de preço |

### Achados do escopo anterior a validar
Relatos anteriormente levantados no Reclame Aqui: divergência GPS entre app/painel; dispositivos sem atualização; cobrança/cancelamento; quilometragem acima de um milhão; taxas de cartão combustível. Links individuais não foram recuperados nesta consolidação; tratar como hipóteses, não afirmações comprovadas contra fornecedores. O benchmarking Trimble 2024 anteriormente mencionado (53,1% combustível, 51,4% mão de obra, 33,6% adequação tecnológica) e a contagem de categorias do G2 não foram reconfirmados na íntegra. Não utilizar esses números em materiais externos até validar a publicação e sua metodologia. Manter como cenários de teste: medição acima de 1 milhão, divergência de fontes, conectividade offline, faturamento transparente, custo efetivo do abastecimento.

## Dores, solução e hipótese de sucesso
| Dor | Resposta do SaaS | Métrica de validação |
|---|---|---|
| Custo desconhecido | Ledger por ativo/projeto e custo/km | ≥95% dos custos classificáveis no piloto |
| Combustível elevado | Ciclos válidos, comparação por categoria, ANP | ≥90% lançamentos completos; revisar precisão das anomalias |
| Quebras inesperadas | Planos preventivos, OS, escalonamento | ≥90% preventivas no prazo após baseline |
| Esquecimento de vencimentos | Alertas por antecedência e responsáveis | 100% documentos cadastrados com validade e responsável |
| Falta de registros | PWA/offline, WhatsApp e cobrança | ≥85% motoristas ativos por semana |
| Planilhas/WhatsApp dispersos | Importação e centralização | Tempo de cadastro de abastecimento ≤60 s mediana |
| Despesa sem justificativa | Comprovantes e alçadas | ≥95% despesas com evidência quando exigida |
| Veículo ocioso | Reservas, utilização, custo fixo | Ociosidade com causa registrada; redução a validar |
| Responsabilidade incerta | Histórico de atribuições temporal | ≥95% viagens com condutor |
| Relatório não confiável | Evidência, frescor, qualidade, reconciliação | Diferença financeira de teste = R$0,00 |
| Multas e prazos | Alertas de indicação, recurso, pagamento | Zero prazo conhecido perdido por falha do sistema |
| Complexidade de configuração | Pacotes, importação, assistente MCP | Primeiro resultado em até 30 min com dados disponíveis |
| Renovação sem análise | TCO comparativo | Cenários com premissas explícitas |
| Pendências esquecidas | Central e escalonamento | ≥90% ocorrências críticas tratadas no SLA |
| Integração indisponível | Monitor de saúde e ingestão idempotente | Detectar atraso conforme SLA do conector |
| Cobrança obscura | Billing auditável e exportação | Zero divergência na reconciliação de fatura |

## Concorrentes e posicionamento
Cobli: telemetria; Ticket Log: transações de combustível/manutenção; Prolog: pneus, inspeções, manutenção; Fleetio: gestão integrada; Samsara: operações conectadas. Não presumir que não possuam IA ou automação. Diferenciar por regras editáveis, ações com acompanhamento até resolução, gestão independente de hardware, interface conversacional, custos por obra e evidência de economia. Fazer matriz de funcionalidades atualizada durante D0 e entrevistas com clientes reais.

## Modelo comercial e validação
Sugestão ilustrativa: R$30/mês por veículo ativo (equivalente aproximado a R$1/dia em mês de 30 dias), usuários/motoristas sem cobrança adicional inicialmente; telemetria +R$15/ativo; mensagens +R$30/tenant; IA +R$49/tenant. Validar margem, limites, custo de fornecedores e disposição a pagar antes de publicar. 100 empresas ×15 ativos ×R$30 = R$45 mil MRR, R$540 mil anualizado, sem adicionais, impostos ou churn. Exemplo ROI: 20 veículos × R$1.800 combustível ×5% +20×R$600 manutenção×5% = R$2.400 potencial/mês; assinatura R$600; saldo hipotético R$1.800. Não prometer economia. Cancelamento e proporcionalidade conforme contrato, exportação e retenção explícitas.

## Descoberta D0
Entrevistar pelo menos 10 gestores e 10 motoristas em 2–3 segmentos; observar lançamentos reais e pedir exemplos anonimizados. Registrar dor, frequência, impacto, solução atual, disposição a pagar. Validar fluxo com 2 pilotos, ambos com baseline de 30 dias. Perguntas: quanto tempo leva fechar mês? quantas manutenções vencem? como provar consumo? qual a última falha de ferramenta? qual dado falta? quais verificações quer receber sem abrir tela? quem autoriza bloqueio administrativo? Quais integrações já contratadas? Fazer teste de usabilidade e revisar roadmap com dados. Metas são propostas, não resultados medidos.
