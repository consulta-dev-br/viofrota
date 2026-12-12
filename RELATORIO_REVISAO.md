# RELATÓRIO TÉCNICO — viofrota (para revisão)

> **Atualização 2026-12-12:** persistência migrada de JSON para **SQLite criptografado**
> (AES-256-GCM) — ver seção 6 e `auditoria-site.md`. O restante descreve o estado na data original.

> **Pedido:** revisar este relatório e o código-fonte apontado, apontando falhas de
> segurança, arquitetura, correções funcionais e melhorias.
> **Repositório:** https://github.com/consulta-dev-br/viofrota (público)
> **Local:** `/Users/tony/Documents/ChatGPT/viofrota`
> **Commits:** `d7b4751` (base), `eb4b42f` (fotos + auditoria + mobile)
> **Data:** 2026-12-11

---

## 1. O que é

SaaS open source de validação de documentos brasileiros via QR Code VIO
(CNH, CIN, CRLV-e) para frotas, locadoras, apps de transporte e portaria.
Construído sobre a API pública **https://consulta.dev.br** (plataforma
`zuri-vio`), na mesma pegada da plataforma original: **Next.js + login
passwordless OTP + Docker**.

**Causas de negócio (casos de uso implementados):**
1. Cadastro de motoristas/colaboradores (CNH/CIN) com auto-preenchimento.
2. Cadastro/validação de veículos (CRLV-e) com conferência de placa.
3. Fluxo combinado frotas/transporte (motorista + veículo).
4. Check-in/portaria com sugestão de liberação (decisão fica no cliente).
5. Demo didática da API (JSON bruto).
6. Painel de auditoria com fotos de todas as consultas.

---

## 2. Stack e dependências

| Item | Valor |
|---|---|
| Framework | Next.js `^16.3.4` (App Router, `output: "standalone"`) |
| React | `^19.2.8` |
| Validação | zod `^4.5.4` |
| QR no navegador | zxing-wasm `^3.1.3` |
| E-mail OTP | nodemailer `^10.6.6` |
| Estilo | Tailwind CSS `^3.4.17` |
| Testes | vitest `^4.1.11` |
| Lint | eslint 9 + eslint-config-next (flat config) |
| Node | 22.20.0-alpine (Docker, multi-stage) |
| Persistência | **arquivo JSON** em `DATA_DIR` (default `.data/db.json`) + fotos PNG em `.data/photos/` |

Scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `test`, `security:check`
(lint + typecheck + test + build).

---

## 3. Arquitetura

```
Navegador/celular                      viofrota (Next.js)                 consulta.dev.br
─────────────────                      ───────────────────                 ───────────────
foto do QR Code
  │ zxing-wasm (local, só lê)
  ▼
payload_base64 ──── POST /api/v1/* ───► regras (rules.ts) ──► X-API-Key ──► POST /api/v1/decode/payload
                                          │                                    │
                                          ▼                                    ▼
                                    db.json + .data/photos/            JSON {data, metadata, photo_base64}
```

- A `X-API-Key` do consulta.dev.br vive **somente no servidor** (`VIO_API_KEY`), nunca chega ao browser.
- A imagem do QR nunca sai do dispositivo; só o payload Base64 é enviado ao servidor viofrota.

---

## 4. API — todas as rotas HTTP

Base: rotas App Router em `src/app/api/`. Todas respondem JSON com
`Cache-Control: no-store` via `apiResponse()`. Autenticação por cookie de
sessão (`__Host-vf_session` em produção / `vf_session` em dev, httpOnly,
sameSite strict, secure em produção).

### 4.1 Saúde
| Método | Rota | Auth | Descrição |
|---|---|---|---|
| GET | `/api/health` | pública | `{status:"ok", service, timestamp}` |

### 4.2 Autenticação (passwordless OTP)
| Método | Rota | Auth | Descrição |
|---|---|---|---|
| POST | `/api/v1/auth/request-otp` | pública | `{email}` → gera OTP 6 dígitos, hash HMAC, TTL 10 min, envia e-mail (ou log em dev) |
| POST | `/api/v1/auth/verify-otp` | pública | `{email, code}` → valida, cria usuário se novo, revoga sessões antigas, cria sessão e seta cookie |
| POST | `/api/v1/auth/logout` | sessão | revoga a sessão atual e apaga o cookie |

**Controles:**
- Rate limit `request-otp`: 5/15min por IP, 3/15min por e-mail.
- Rate limit `verify-otp`: 10/15min por IP, 5/15min por e-mail.
- Máx. 5 tentativas de código por registro (depois `OTP_LOCKED`).
- Criação de conta: 5/dia por IP (`ACCOUNT_CREATION_LIMIT`).
- OTP armazenado como HMAC-SHA256 (`hashOtp`), nunca em claro.

### 4.3 Decodificação e negócio (todas exigem sessão — `requireUser()`)
| Método | Rota | Body | Descrição |
|---|---|---|---|
| GET | `/api/v1/motoristas` | — | lista motoristas do usuário |
| POST | `/api/v1/motoristas` | `{payload_base64}` | decodifica **com foto**, valida (regras), salva motorista + auditoria. Erro 422 com `problemas[]` se regra falhar |
| DELETE | `/api/v1/motoristas?id=` | — | remove registro do usuário |
| GET | `/api/v1/veiculos` | — | lista veículos |
| POST | `/api/v1/veiculos` | `{payload_base64, placa_informada?}` | decodifica CRLV, valida placa/Renavam/proprietário e **confere placa informada × documento** |
| DELETE | `/api/v1/veiculos?id=` | — | remove |
| GET | `/api/v1/checkin` | — | últimos 100 acessos |
| POST | `/api/v1/checkin` | `{payload_base64, regra_idade_minima?}` | decodifica **com foto**, aplica regra de idade/documentos, grava check-in com `liberado/motivo`, retorna `sugestao: "liberar"\|"bloquear"` |
| POST | `/api/v1/decode` | `{payload_base64, include_photo_base64?}` | demo didática: repassa à API e devolve o JSON bruto + `payload_hash` + `photo_file`. Rate limit 30/min por usuário |
| GET | `/api/v1/consultas?limit=` | — | auditoria: últimas consultas (máx. 200) |
| GET | `/api/v1/foto?nome=` | — | serve PNG da foto; `readPhoto(ownerId, nome)` exige que o arquivo comece com `<userId>_` (senão 404) |

**Respostas de erro padronizadas:** `{success:false, error, code}` com status
400/401/404/413/415/422/429/502/503.

**Códigos usados:** `RATE_LIMITED`, `OTP_INVALID`, `OTP_LOCKED`,
`ACCOUNT_CREATION_LIMIT`, `UNAUTHENTICATED`, `VALIDATION_FAILED`,
`UPSTREAM_UNAVAILABLE`, `UPSTREAM_ERROR`, `NOT_CONFIGURED`,
`RESPONSE_TOO_LARGE`, `INVALID_INPUT`, `INVALID_JSON`, `PAYLOAD_TOO_LARGE`,
`UNSUPPORTED_MEDIA_TYPE`, `INTERNAL_ERROR`, `EMAIL_UNAVAILABLE`.

---

## 5. Regras de negócio (`src/lib/rules.ts`)

| Função | O que faz |
|---|---|
| `pickField(fields, aliases)` | busca campo por alias tolerando `snake_case`, `camelCase` e chaves compactas (ex.: `data_nascimento`/`datanascimento`) |
| `parseDate(v)` | aceita `dd/mm/yyyy`, `yyyy-mm-dd`, `ddmmyyyy`; retorna `Date` UTC ou `null` |
| `ageFromDate(date, ref?)` | idade com correção de aniversário |
| `isValidCpf(cpf)` | dígitos verificadores reais (módulo 11), rejeita repetidos |
| `isValidPlaca(p)` / `normalizePlaca(p)` | placa antiga `ABC1234` e Mercosul `ABC1D23` |
| `validateMotorista(fields, templateName)` | detecta tipo (cnh/cin/outro pelo template), extrai nome/CPF/nascimento/registro/categoria/validade; problemas: campos ausentes, CPF inválido, **idade < MIN_DRIVER_AGE** (env, default 18), **documento vencido** |
| `validateVeiculo(fields, placaInformada?)` | extrai placa/renavam/chassi/marca-modelo/ano/cor/proprietário; valida formato de placa; **compara placa informada × placa do documento** |

Alias dos campos: `FIELD_ALIASES` documentado por tipo (espelha o catálogo do
consulta.dev.br — `src/lib/first-party-autofill-fields.ts` do projeto original).

---

## 6. Persistência (`src/lib/db.ts`)

Armazenamento JSON com escrita atômica (`tmp` + `rename`, modo `0600`,
diretório `0700`). Nenhum arquivo `.data/` ou `.env` é versionado (`.gitignore`).

**Coleções:**
| Coleção | Registros | Observação |
|---|---|---|
| `users` | `{id,email,createdAt}` | |
| `otps` | hash do e-mail, hash do código, expira, tentativas | TTL 10 min, máx. 5 tentativas |
| `sessions` | hash do token → userId + expiração | 7 dias; podadas ao salvar |
| `rateLimits` | `{count, resetAt}` por chave hash | janela fixa, poda ao expirar |
| `motoristas` | dados + `payloadHash` + `photoFile` + template | |
| `veiculos` | dados + `placaConfere` + `payloadHash` | |
| `checkins` | nome/doc/liberado/motivo/`photoFile` | últimos 100 na listagem |
| `consultas` | **auditoria completa** (ver §7) | retenção: últimas 2.000 |

---

## 7. Auditoria e fotos

**`consultas` (toda leitura, sucesso OU falha):**
```ts
{ id, userId, fluxo: "motorista"|"veiculo"|"checkin"|"decode",
  sucesso, erro?, templateName?,
  campos: Record<string,string>,   // até 64 campos × 4096 chars (toStringFields)
  payloadHash, photoFile?, problemas?, createdAt }
```
Falhas de upstream (`VioClientError`) e validações recusadas também são
registradas.

**Fotos (`src/lib/photos.ts`):**
- `savePhoto(userId, payloadHash, base64)` → grava `.data/photos/<userId>_<payloadHash>.png`
  (limite 4 MB; remove prefixo `data:image/...;base64,`).
- `readPhoto(ownerId, nome)` → valida `^[\w-]+_[\w-]+\.png$` **e** prefixo
  `<ownerId>_` antes de ler — isola usuários.
- Servidas por `GET /api/v1/foto?nome=` com `Content-Type: image/png` e
  `Cache-Control: private, max-age=3600`.

---

## 8. Frontend (rotas de página)

| Rota | Tipo | Conteúdo |
|---|---|---|
| `/` | SSR | landing; redireciona para `/dashboard` se logado |
| `/auth` | client | login passwordless em 2 passos (e-mail → código), erros inline, `?next=` |
| `/dashboard` | SSR | resumo com cards dos 5 fluxos |
| `/dashboard/motoristas` | client | captura QR, feedback ok/erro com `problemas`, lista com **foto** 56px, remover |
| `/dashboard/veiculos` | client | campo placa informada (upper/máscara), captura QR, lista com placa/Renavam/proprietário |
| `/dashboard/checkin` | client | campo idade mínima, feedback 🟢/🔴 com sugestão, lista compacta com foto e hora |
| `/dashboard/consultas` | client | auditoria com miniatura, badge SUCESSO/FALHA, **modal** com foto grande, todos os campos, problemas, hash |
| `/dashboard/demo` | client | JSON bruto com botão copiar |

**Layout do painel (`dashboard/layout.tsx`):**
- Header sticky com backdrop-blur; nav horizontal em `md+`.
- **Barra fixa inferior** (só mobile, `md:hidden`) com scroll horizontal — uso em campo.
- `pb-16` no main para não cobrir conteúdo sob a barra.
- E-mail do usuário + botão Sair.

**Componentes:**
- `QrCapture.tsx`: input `file` oculto com `accept="image/*" capture="environment"`
  (celular abre a câmera traseira), decodifica via `zxing-wasm/reader` **no navegador**
  (só QRCode), converte texto → Base64 e emite o payload. Estados de busy/erro/arquivo.
- `LogoutButton.tsx`: POST logout + navega.

**Visual:** tema claro/escuro automático via CSS variables
(`globals.css`, `prefers-color-scheme`), sem JS de tema.

---

## 9. Segurança (o que foi aplicado)

1. Chave da API externa só no servidor (`process.env.VIO_API_KEY`).
2. Sessão em cookie `__Host-*` httpOnly/sameSite strict/secure.
3. OTP com HMAC, expiração, limite de tentativas e rate limit por IP+e-mail.
4. `readJson`: valida Content-Type, limite de bytes (64 KB), Zod em todo body.
5. Rate limits por usuário nas rotas de decodificação (30/min).
6. Isolamento de fotos por dono (§7).
7. Escopo em todas as operações de listagem/remoção (`userId` do registro logado).
8. IP via `x-forwarded-for` com `TRUSTED_PROXY_HOPS` configurável.
9. `.data/` e `.env` fora do Git; Docker `USER node`, healthcheck.
10. Gate `security:check` antes de publicar.

**Testes (6, `src/lib/rules.test.ts`):** CPF válido/inválido, placas
antiga/Mercosul/normalização, 3 formatos de data, idade (limite de aniversário),
mapeamento CNH + regra de idade, identificação de CIN + CRLV com conferência
de placa divergente.

---

## 10. Docker

- `Dockerfile` multi-stage (deps → builder → runner) sobre
  `node:22.20.0-alpine3.22`, `DATA_DIR=/app/.data`, healthcheck `/api/health`,
  usuário `node`.
- `docker-compose.yml`: porta 3000, variáveis via `.env` (`VIO_API_KEY` e
  `SESSION_SECRET` obrigatórios — o compose falha sem eles), volume
  `viofrota-data`, `restart: unless-stopped`.

---

## 11. Pendências / limitações conhecidas (para o revisor)

1. **JSON em arquivo** — sem concorrência multi-instância; planejado migrar
   para SQLite/Postgres.
2. **Sem webhook de saída** (HMAC) para o sistema do cliente — próximo passo.
3. **Sem alerta de vencimento** — datas são salvas, mas não há job de aviso.
4. **Sem testes de rota/integração** — só unitários das regras (6).
5. **Sem CSRF token explícito** — depende de sameSite strict (reavaliar).
6. **Fotos sem expiração/limpeza** — arquivos não são removidos ao apagar registro.
7. **`consultas` guarda campos de documento em claro** — PII no disco; considerar
   criptografia em repouso (o projeto original usa AES-GCM).
8. **Rate limit em memória/arquivo** — zera em restart, não serve múltiplas réplicas.
9. **Landing simples**, sem SEO (metadata básica), sem analytics.
10. **zxing-wasm só lê QRCode** — correto para VIO, mas falha se o QR for de outro formato.
11. **`app` no Docker não roda `predev`/assets** — não há script de assets aqui (ok).
12. Possível duplicação de `photoFile` entre motorista e consulta com mesmo payload
    (mesmo arquivo, é intencional — dedup por hash).

---

## 12. Comandos de verificação

```bash
cd /Users/tony/Documents/ChatGPT/viofrota
npm ci
npm run security:check   # lint + typecheck + test + build
docker compose up --build
```

**Status do gate (última execução):** lint 0 erros/0 warnings · typecheck limpo ·
6/6 testes · build OK (20 rotas geradas) · `npm audit` 0 vulnerabilidades.
