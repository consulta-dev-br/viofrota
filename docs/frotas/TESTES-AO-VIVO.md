# Testes ao vivo com agentes — PAUSADO (documentado)

**Status:** ⏸️ **Pausado por decisão do operador (12/12/2026).**
Esta etapa **fica parada** até o operador disponibilizar as credenciais/ambientes
abaixo. Nada aqui bloqueia o restante do produto: tudo que pode ser testado
sem contas externas já está testado (85 testes no Allure + E2E Playwright +
Postgres real no CI).

## O que está pausado

| # | Teste ao vivo | Credencial/ambiente necessário | Hoje (substituto pronto) |
|---|---|---|---|
| 1 | **ChatGPT com MCP custom** | Conta ChatGPT com MCP custom liberado + workspace do operador; servidor MCP acessível via HTTPS público | MCP HTTP stateless testado localmente (`POST /api/v1/mcp`, `initialize/tools/list/tools/call`) |
| 2 | **WhatsApp Cloud API oficial** | App Meta Cloud API (número, `WHATSAPP_TOKEN`, verify token, templates aprovados, opt-in) | Sandbox HMAC + dedup + conversa em etapas (`/api/v1/whatsapp/webhook`) |
| 3 | **Rastreador GPS real** | Dispositivo ou simulador de hardware do fornecedor + credenciais do adapter | Adapter de ingestão idempotente + replay sintético (`/api/v1/telemetry`) |
| 4 | **A052 — recall** | Fonte/feed autorizado de recalls de veículos | Inexistente — único executor do catálogo não implementado |

## Quando retomar (checklist para o operador)

1. **ChatGPT/MCP**: publicar o viofrota num HTTPS público (ou túnel), gerar uma
   chave `vfk_…` com escopos `mcp:tools` + leitura/escrita necessárias e
   cadastrar o MCP custom no ChatGPT. Validar: `initialize`, `tools/list`,
   consulta com tenant A vs B (isolamento), escrita com confirmação.
2. **WhatsApp**: criar app na Meta, cadastrar número, `WHATSAPP_TOKEN` +
   `WHATSAPP_WEBHOOK_SECRET` no `.env` do servidor, verify token no webhook,
   aprovar templates. Validar o fluxo "Abasteci R$280, 45.320 km" de ponta a ponta.
3. **GPS**: apontar o rastreador (ou simulador do fornecedor) para
   `POST /api/v1/telemetry` com chave `telemetria:write`; validar A104/A105/A111 com eventos reais.
4. **A052**: indicar a fonte de recall (API/página/feed) e a chave/contrato de acesso.
5. Registrar evidências (prints/respostas) e atualizar este arquivo com o resultado.

## O que NÃO fazer enquanto pausado

- Não usar número pessoal/real no sandbox nem expor chaves em prints/commits.
- Não marcar A052 ou os agentes como "testados" em material comercial.
- Segredos de produção continuam só no servidor (ver `AGENTS.md`).