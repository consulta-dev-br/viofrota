# Instalação e pré-testes — viofrota

Roteiro único para subir o viofrota (local, Docker ou VPS) e validar antes
de usar em produção. Leia também o `AGENTS.md` (responsabilidade
operacional) — em produção, segredos nunca saem da máquina.

## 1. Pré-requisitos

- Docker + Compose v2 **ou** Node 22.20+ e npm
- Internet de saída para `https://consulta.dev.br` e para o SMTP
- Conta no [consulta.dev.br](https://consulta.dev.br) para gerar a `VIO_API_KEY`
- SMTP válido (obrigatório em produção; em dev sem SMTP o OTP sai no console)

## 2. Segredos

```bash
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 32   # DATA_ENCRYPTION_KEY (guarde separada do backup!)
```

Copie `.env.example` para `.env` e preencha: `VIO_API_KEY`,
`SESSION_SECRET`, `DATA_ENCRYPTION_KEY`, `SMTP_*`, `APP_ORIGIN`.
`TRUSTED_PROXY_HOPS` fica `0` salvo se houver proxy seu na frente.

## 3. Instalação

Via Docker (recomendado):

```bash
git clone https://github.com/consulta-dev-br/viofrota.git
cd viofrota
cp .env.example .env
docker compose up --build -d
docker compose ps                      # viofrota: Up (healthy)
curl -s http://localhost:3000/api/health
```

Local (desenvolvimento): `npm ci && npm run dev`.

## 4. Pré-testes obrigatórios

```bash
npm run security:check                 # lint + typecheck + testes + build
npm audit --omit=dev --audit-level=high
curl -s http://localhost:3000/api/health
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost:3000/dashboard
# esperado: 307 .../auth?next=/dashboard
```

Checklist funcional (use um documento **seu** ou QR de teste autorizado):

- [ ] Gate automatizado verde e 0 vulnerabilidades altas
- [ ] `/api/health` 200 com headers de segurança (CSP, nosniff, frame DENY)
- [ ] Login OTP: entra com código certo; 5 erros bloqueiam; sem SMTP em produção retorna 503 (sem vazar código no log)
- [ ] Demo da API retorna JSON com `data` + `template_name`
- [ ] Motorista cadastra e a foto aparece no card
- [ ] Veículo com placa divergente é recusado; com placa correta, cadastra
- [ ] Check-in registra sugestão 🟢/🔴
- [ ] Consultas mostra todas as leituras (inclusive recusadas), com foto no detalhe
- [ ] Webhook de teste recebe `document.decoded` com assinatura válida e aparece como ENTREGUE no log de entregas
- [ ] Equipe: convite completa no primeiro login do convidado e o papel `viewer` não consegue cadastrar (403)
- [ ] Chave de API de leitura lê motoristas e é recusada ao cadastrar (403); chave revogada retorna 401
- [ ] MCP: `initialize` + `tools/list` respondem e `tools/call` cadastra/consulta com chave `mcp:tools`
- [ ] PII fora do disco em claro: `grep -a "SEU-NOME-DE-TESTE" db.sqlite` sem resultado; arquivos `0600`
- [ ] Backup do volume ensaiado com restore em ambiente limpo (mesma `DATA_ENCRYPTION_KEY`)
- [ ] Rollback identificado (imagem/commit anterior) antes de implantar

Se havia um `db.json` legado: confirme a migração para `db.sqlite` e
**apague `db.json.migrated`** (texto puro) com segurança depois de validar.

Um item vermelho = **NO-GO**: não implante. Registre data, commit e parecer
sem expor segredos nem PII.

## E2E (Playwright)

```bash
npm run e2e:install   # baixa o Chromium (uma vez)
npm run e2e           # sobe mocks (VIO/SMTP) + app dev e roda o fluxo completo
```

O fluxo cobre login OTP (código capturado do SMTP fake), scan de QR de teste
com foto, histórico, alerta de vencimento, criação de chave de API na UI e
chamada MCP com essa chave. Roda no CI em job próprio.
