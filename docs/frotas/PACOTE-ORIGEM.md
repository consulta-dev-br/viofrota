# SaaS de Gestão Ativa de Frotas — pacote de implementação
**Versão 1.0 | 12/12/2026 | Baseline proposta para aprovação**

Objetivo: construir uma plataforma multiempresa de gestão econômica e operacional de frotas que detecta problemas, encaminha responsáveis e acompanha a solução automaticamente. O código do produto ainda não existe neste pacote: os documentos constituem a especificação de implementação; os testes executáveis são um modelo de referência isolado, não homologação do futuro SaaS.

## Ordem de leitura e execução
1. `docs/01-produto.md` — requisitos e escopo consolidado.
2. `docs/02-pesquisa.md` — dores, evidências, posicionamento e validação comercial.
3. `docs/03-arquitetura.md` — arquitetura, dados, segurança e contratos.
4. `docs/04-automacoes.md` + `catalogos/automacoes.csv` e `.json` — motor e 120 regras.
5. `docs/05-chatgpt.md` + `catalogos/ferramentas_mcp.csv` — IA, MCP e WhatsApp.
6. `docs/06-implementacao.md` + `catalogos/backlog.csv` — entregas, dependências, metas e aceite.
7. `docs/07-testes.md` + `catalogos/testes.csv` — casos e critérios de homologação.
8. `docs/08-operacao.md` — implantação, segurança, suporte e piloto.
9. `contratos/automation.schema.json` e exemplo — contrato inicial de regras.
10. `simulacao/` — fixtures sintéticas, testes de referência e resultado da execução.

## Início imediato
- Aprovar as premissas e selecionar dois clientes-piloto com perfis distintos.
- Abrir épicos e tarefas usando `catalogos/backlog.csv` (UTF-8 BOM; separador ponto e vírgula).
- Iniciar D0 e D1; não implementar IA antes de estabilizar permissões e regras de negócio.
- A cada entrega: demonstrar fluxo ponta a ponta, executar testes, anexar evidências, atualizar matriz e aprovar gate.
- Executar simulação: `cd simulacao && python3 -m unittest -v` (biblioteca padrão, sem credenciais).

## Premissas e limites
Brasil, 3–100 veículos inicialmente, Go + PostgreSQL + web/PWA, sem rastreador obrigatório, cobrança mensal por veículo ativo; TMS, roteirização avançada e hardware próprio fora do MVP. Todas as datas relativas, limites, SLAs, valores e metas são propostas e devem ser aprovados no D0. Fontes anteriores não reconfirmadas foram marcadas na pesquisa; não usar números não verificados em publicidade. Nenhum teste de integração real, carga, segurança ou produção foi executado; somente a simulação local descrita no relatório. Nenhuma automação real foi ativada. Formato Markdown/CSV/JSON escolhido para facilitar versionamento em Git e importação em ferramentas de tarefas.
