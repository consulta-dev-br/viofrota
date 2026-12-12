# Agentes externos, MCP e A2UI

O viofrota pode ser operado por **sistemas e agentes externos** de três formas:

| Canal | Para quem | Autenticação |
|---|---|---|
| **UI** (`/dashboard`) | Pessoas da equipe logadas (OTP) | Sessão com organização ativa |
| **API REST** (`/api/v1/*`) | Sistemas do cliente (ERP, app, automações) | `X-API-Key` com escopos |
| **MCP** (`POST /api/v1/mcp`) | Agentes/LLMs via ferramentas | `X-API-Key` com escopo `mcp:tools` |

## Multi-tenant

- Cada instalação serve **várias organizações**; cada organização pode ter
  **vários membros** com papéis **admin / operator / viewer**.
- Todos os dados (motoristas, veículos, check-ins, consultas, webhooks,
  entregas, fotos) são **escopados pela organização**.
- O primeiro acesso cria a organização pessoal "Minha frota" (admin).
- Convites por e-mail se completam no primeiro login (OTP) daquela conta.
- A organização ativa troca no seletor do topo (sessão) ou vem da chave de API.

## Chaves de API (gestão para clientes)

- Criadas em **Dashboard → Chaves API** (só admins); a chave completa
  (`vfk_…`) aparece **uma vez** — guarde-a no cofre do cliente.
- No servidor ficam só hash + prefixo + últimos 4. Porte: revogar na tela.
- Escopos disponíveis: `decode`, `motoristas:read/write`, `veiculos:read/write`,
  `checkin:read/write`, `consultas:read`, `webhooks:manage`, `mcp:tools`.
- Uso: header `X-API-Key: vfk_...` (ou `Authorization: Bearer vfk_...`).
  Rate limit por chave/organização; último uso registrado.
- Gestão de equipe/chaves **não** é feita por chave de API — só por sessão (admin).

Exemplo:

```bash
curl https://SEU-VIOFROTA/api/v1/motoristas \
  -H "X-API-Key: vfk_..."
```

## MCP (Model Context Protocol)

Endpoint stateless JSON-RPC 2.0 sobre HTTP: `POST /api/v1/mcp`.

```http
POST /api/v1/mcp
X-API-Key: vfk_...
Content-Type: application/json

{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}
```

Métodos: `initialize`, `ping`, `tools/list`, `tools/call` (notificações retornam 202).

Ferramentas:

| Tool | Escopo | O que faz |
|---|---|---|
| `viofrota.decode_document` | `decode` | Decodifica QR VIO e devolve os campos (+ foto opcional) |
| `viofrota.create_motorista` | `motoristas:write` | Valida CNH/CIN e cadastra na organização |
| `viofrota.create_veiculo` | `veiculos:write` | Valida CRLV-e e cadastra o veículo |
| `viofrota.checkin_document` | `checkin:write` | Registra check-in e sugere liberar/bloquear |
| `viofrota.list_motoristas` | `motoristas:read` | Lista motoristas da organização |
| `viofrota.list_consultas` | `consultas:read` | Histórico de consultas |
| `viofrota.render_consulta_card` | `consultas:read` | Cartão **A2UI** da consulta (abaixo) |

Erros de validação voltam como `isError: true` com a mensagem — o agente
decide como tratar; nada é cadastrado em caso de recusa (mas a tentativa
fica na auditoria).

## A2UI (agente → interface)

A tool `render_consulta_card` devolve uma **superfície A2UI**: um JSON
declarativo de componentes que o host do agente renderiza na interface,
sem o agente gerar HTML:

```json
{
  "a2ui": {
    "surfaceId": "consulta-cons_...",
    "components": [
      { "id": "root", "component": "Column", "children": ["title", "status", "field-0"] },
      { "id": "title", "component": "Text", "text": { "literalString": "CNH Digital" }, "usageHint": "h2" },
      { "id": "status", "component": "Text", "text": { "literalString": "Consulta concluída" } },
      { "id": "field-0", "component": "Text", "text": { "literalString": "nome: Maria Exemplo" } }
    ]
  }
}
```

Fluxo típico do agente: lê o QR → chama `create_motorista`/`checkin_document`
→ chama `render_consulta_card` com o id da consulta → exibe o cartão ao
usuário e resume a decisão. A foto não viaja no A2UI (fica no painel, atrás
de sessão) — o cartão indica quando ela existe.

## Boas práticas para quem integra

- Use **uma chave por sistema/agente** (escopos mínimos) e revogue ao trocar de fornecedor.
- Deduplique webhooks por `X-Webhook-Id`; valide a assinatura e o timestamp.
- Nunca coloque a chave em código de navegador/app público — só em servidor.
- Trate `403 FORBIDDEN_SCOPE` como erro de configuração da chave, não de usuário.
