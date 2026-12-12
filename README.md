# viofrota 🚚

SaaS **open source** de validação de documentos brasileiros via QR Code VIO — CNH, CIN e CRLV-e — para frotas, locadoras, apps de transporte e portaria.

Construído sobre a API do [consulta.dev.br](https://consulta.dev.br), na mesma pegada da plataforma: **Next.js + login passwordless (OTP por e-mail) + Docker**.

## Gestão ativa de frotas (especificação incorporada)

A partir da especificação `SaaS_Gestao_Frotas` (PRD, arquitetura, catálogo de
**120 automações**, backlog, 58 ferramentas MCP e 407 casos de teste em
[`docs/frotas/`](docs/frotas/)), o viofrota evoluiu de validador de documentos
para **gestão ativa de frotas** multi-tenant:

- **Frota**: veículos (cadastro manual ou via CRLV, placa única por org,
  tanque/hodômetro/filial/centro de custo), **abastecimentos** com ciclo
  cheio/parcial, preço efetivo e idempotência por `externalId`
- **Financeiro**: despesas em centavos por competência, rateio exato, fluxo de status
- **Manutenção**: planos por km/data (primeiro limite), OS com estados
- **Documentos** da frota alimentando os alertas de vencimento junto da CNH
- **Ocorrências**: central com severidade, transições válidas e resolução por evidência
- **Reservas**: conflito por sobreposição (encostar não conflita), aprovação
- **Automações**: motor tipado (A001 consumo, A002 tanque, documentos) com
  **preview dry-run, aprovação por token de uso único, execução deduplicada**
  e log de runs; matemática de frota portada da simulação de referência (S01–S16)
- **Relatório de frota**: custo/km, gasto, ocorrências, manutenções devidas
- MCP ganha `fleet_summary`, `list_vehicles`, `record_fuel_entry` e ocorrências

Fora do escopo atual (bloqueados por integração/dados, declarados no backlog):
telemetria GPS/hardware, WhatsApp real, billing por gateway, pneus/estoque
completos e as demais regras do catálogo sem executor — nenhuma é vendida como pronta.

## Multi-tenant, API para clientes e agentes (MCP/A2UI)

- **Organizações com múltiplos membros** (admin/operator/viewer): todos os
  dados são escopados pela organização; convites por e-mail se completam no
  primeiro login. Troque a organização ativa no seletor do topo.
- **Chaves de API por organização** (Dashboard → Chaves API): escopos
  granulares (`decode`, `motoristas:read/write`, …, `mcp:tools`), mostradas
  uma única vez, revogáveis, com último uso registrado. Sistemas externos
  usam `X-API-Key` nas mesmas rotas `/api/v1/*`.
- **Servidor MCP** em `POST /api/v1/mcp` para agentes/LLMs operarem o
  viofrota com ferramentas (decodificar, cadastrar, check-in, listar) e a
  tool `render_consulta_card`, que devolve uma **superfície A2UI**
  (cartão declarativo no padrão agent-to-UI do Google) para o host exibir.
- Detalhes e exemplos: [`docs/AGENTES-MCP-A2UI.md`](docs/AGENTES-MCP-A2UI.md).

## Casos de uso

| Fluxo | O que faz |
|---|---|
| **Motoristas (CNH/CIN)** | Lê o QR Code no cadastro e preenche nome, CPF, nascimento, nº do documento — com checagem de idade, CPF e vencimento |
| **Veículos (CRLV-e)** | Valida placa, Renavam, chassi, marca/modelo, ano e proprietário; confere a placa informada no formulário contra o documento |
| **Frotas / transporte** | Motorista + veículo no mesmo fluxo de aprovação |
| **Check-in / portaria** | Leitura rápida de CNH/CIN com sugestão de liberação (a decisão final é do sistema do cliente) |
| **Demo da API** | Mostra o JSON bruto que a API do consulta.dev.br retorna — material didático de integração |

## Arquitetura

```
App (foto/QR) ──payload base64──► viofrota (Next.js) ──X-API-Key──► API consulta.dev.br
                                        │
                                        ├── regras: idade, CPF, placa, vencimento
                                        ├── persistência (linhas por registro no SQLite ou Postgres, PII criptografada)
                                        └── resposta JSON ao painel
```

- A chave da API fica **somente no servidor** (nunca no navegador).
- Decodificação do QR acontece no navegador (`zxing-wasm`); só o payload viaja.
- Rate limit por usuário + hash do payload (não reprocessa repetido).

## Rodando

### Local

```bash
cp .env.example .env
# edite .env: VIO_API_KEY (consulta.dev.br/dashboard), SESSION_SECRET e
# DATA_ENCRYPTION_KEY (openssl rand -hex 32 cada um)
npm ci
npm run dev
```

> Sem `SMTP_HOST`, o código OTP sai no console do terminal (apenas em desenvolvimento).

### Docker

```bash
cp .env.example .env   # configure VIO_API_KEY, SESSION_SECRET e DATA_ENCRYPTION_KEY
docker compose up --build
```

📖 Passo a passo completo de instalação **e pré-testes obrigatórios**
(gate, smoke, OTP, funcional, criptografia, backup/restore, rollback):
[`docs/INSTALACAO.md`](docs/INSTALACAO.md).

Acesse `http://localhost:3000`. Os dados ficam no volume `viofrota-data`.

## Login passwordless

Mesmo fluxo do consulta.dev.br: e-mail → código de 6 dígitos (10 min, máx. 5 tentativas) → sessão em cookie `__Host-vf_session` (httpOnly, sameSite strict). Rate limit por IP e por e-mail nas requisições de OTP.

## Estrutura

```
src/
├── app/
│   ├── page.tsx                 # landing
│   ├── auth/page.tsx            # login passwordless
│   ├── dashboard/               # resumo, motoristas, veículos, check-in, demo
│   └── api/v1/
│       ├── auth/                # request-otp, verify-otp, logout
│       ├── decode/              # demonstração do contrato da API
│       ├── motoristas/          # CRUD + validação CNH/CIN
│       ├── veiculos/            # CRUD + validação CRLV-e
│       └── checkin/             # registro de acesso com regra
├── components/QrCapture.tsx     # leitura de QR via câmera/arquivo
└── lib/
    ├── vio-client.ts            # cliente da API consulta.dev.br
    ├── rules.ts                 # regras: idade, CPF, placa, vencimento
    ├── db.ts                    # SQLite (node:sqlite) + migração do JSON legado
    ├── encryption.ts            # AES-256-GCM (PII em repouso)
    ├── auth.ts / security.ts    # OTP, sessões, cripto
    └── mail.ts                  # envio de OTP (SMTP)
```

## Webhooks de saída (seu CRM/ERP recebe a consulta)

Configure um endpoint em **Dashboard → Webhooks**. A cada consulta
(`document.decoded`) ou recusa de validação (`document.rejected`), o viofrota
faz `POST` no seu endpoint com assinatura HMAC-SHA256, retry (3 tentativas)
e log de entrega no painel.

Headers: `X-Webhook-Signature: v1=<hmac>`, `X-Webhook-Timestamp` (unix),
`X-Webhook-Id` (deduplicar por ele), `X-Webhook-Event`. A assinatura cobre
`"<timestamp>.<corpo bruto>"`.

```javascript
import crypto from "crypto";

app.post("/webhooks/viofrota", (req, res) => {
  const ts = req.headers["x-webhook-timestamp"];
  const sig = req.headers["x-webhook-signature"];
  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.status(401).end();
  const expected = "v1=" + crypto.createHmac("sha256", process.env.WEBHOOK_SECRET)
    .update(`${ts}.${req.rawBody}`).digest("hex"); // req.rawBody = corpo bruto (verify do express.json)
  if (sig?.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return res.status(401).end();
  }
  res.status(200).end("OK"); // processe e deduplique por x-webhook-id
});
```

A foto (`photo_base64`) só viaja se você ativar "incluir foto" no endpoint.

## Contrato da API usada

```bash
curl -X POST https://consulta.dev.br/api/v1/decode/payload \
  -H "Content-Type: application/json" \
  -H "X-API-Key: SUA_CHAVE" \
  -d '{"payload_base64":"<BASE64_DO_QR>","include_photo_base64":false}'
```

A resposta traz `data` (campos do documento), `metadata.template_name` (documento identificado automaticamente — não é preciso dizer se é CNH ou CIN) e opcionalmente a foto.

## Segurança

- Segredos só via ambiente (`.env` nunca versionado; `.data/` ignorado).
- PII criptografada em repouso (AES-256-GCM, `DATA_ENCRYPTION_KEY` obrigatória em produção). Na migração do JSON legado, o arquivo antigo é arquivado como `db.json.migrated` (0600, ainda em texto puro) — **apague-o com segurança após confirmar que o SQLite abriu corretamente**.
- OTP com hash HMAC, expiração e limite de tentativas.
- **Consultas CEP/CNPJ sem chave** (servidor): ViaCEP para CEP; CNPJ em cadeia
  CNPJa Open → OpenCNPJ → CNPJ.ws, com DV validado e retorno padronizado.
  Rotas autenticadas `GET /api/v1/external-lookups/cep/{cep}` e `.../cnpj/{cnpj}`
  (escopo `frota:read`, rate limit por usuário/IP). Na Frota, os botões
  Buscar CEP/CNPJ preenchem o formulário para revisão antes de salvar.
- Body limit, validação Zod em toda rota, rate limit por escopo.
- Antes de publicar: `npm run security:check` (lint + typecheck + test + build).

## Testes e relatório Allure 3

```bash
npm test            # Vitest (reporter padrão)
npm run test:allure # gera allure-report/ (Allure 3) a partir dos mesmos testes
```

O relatório agrupa os testes por arquivo/describe (regras, segurança/
persistência, webhooks) e fica fora do Git (`allure-results/` e
`allure-report/` no `.gitignore`). No CI, cada push/PR publica o relatório
como artifact `allure-report`. Nunca anexe PII, fotos ou segredos como
attachment de teste.

## ⚠️ Responsabilidade operacional (leia antes de implantar)

Quem usa, revisa ou implanta este software assume a responsabilidade
operacional sobre o ambiente onde ele roda:

- **Segredos nunca saem da máquina**: nada de `.env`, `VIO_API_KEY`,
  `SESSION_SECRET` ou `DATA_ENCRYPTION_KEY` em Git, issues, chats ou logs.
- **Backup verificado antes de qualquer mudança** em produção (banco SQLite
  + volume de dados), com restore testado. Backup sem verificação = sem backup.
- **Portão GO/NO-GO**: commit identificado + build verde + healthcheck OK +
  rollback definido. Um item vermelho = não implanta.
- **Chaves de criptografia são sua responsabilidade**: guarde a
  `DATA_ENCRYPTION_KEY` separada do backup; perdê-la significa perder os
  dados criptografados.
- **Após a migração** do JSON legado, apague `db.json.migrated` (ainda em
  texto puro) com segurança depois de confirmar o SQLite íntegro.
- Registre o resultado (data, commit, parecer) sem expor PII nem credenciais.

> Software sem backup verificado, sem healthcheck e sem rollback não entra
> em produção — independente de urgência ou demonstração.

## Licença

MIT
