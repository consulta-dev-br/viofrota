# AGENTS.md — viofrota

> **Leia antes de usar, alterar, revisar ou implantar este software.**
> Vale para pessoas e para agentes de IA. Quem ignora uma regra abaixo é
> responsável pelo dano.
>
> A instrução operacional completa do operador (guardião da VPS) é mantida
> **fora deste repositório**, no arquivo `INSTRUCAO-DE-LEITURA.md` da pasta
> `_vps` do operador. Em caso de dúvida ou conflito, ela prevalece sobre este
> arquivo. Resumo obrigatório abaixo.

## Sobre este projeto

SaaS open source de validação de documentos brasileiros via QR Code VIO
(CNH, CIN, CRLV-e), construído sobre a API pública do consulta.dev.br.
Stack: Next.js 16 (App Router) + TypeScript + Tailwind + SQLite
(`node:sqlite`, WAL) com PII criptografada em repouso (AES-256-GCM).

> ⚠️ **Next.js 16 tem breaking changes** em relação a versões anteriores.
> Antes de escrever código de framework, leia o guia relevante em
> `node_modules/next/dist/docs/` e respeite os avisos de depreciação.

## Responsabilidade operacional (obrigatório)

1. **Segredos nunca saem da máquina.** Nunca commitar, logar, colar em
   chat/issue/PR ou enviar ao GitHub: `.env`, `VIO_API_KEY`,
   `SESSION_SECRET`, `OTP_HASH_SECRET`, `DATA_ENCRYPTION_KEY`, senhas.
   Relatórios são sanitizados (nomes de chaves sim, valores jamais).
2. **Backup verificado antes de qualquer mudança em produção** (banco
   SQLite + fotos em `.data/`), com restore testado quando aplicável.
   Backup sem verificação = sem backup.
3. **Portão GO/NO-GO para deploy:** commit identificado + gate verde
   (`npm run security:check`) + healthcheck OK + rollback definido.
   Um item vermelho = **não implanta**.
4. **Durante o deploy:** conferir health/restarts/logs antes e depois;
   falhou no meio → parar, reverter pelo plano e registrar o motivo.
5. **Depois:** registrar data, commit/imagem e parecer (GO executado ou
   NO-GO) **sem PII de clientes nem credenciais**.
6. **Chaves de criptografia são responsabilidade do operador:** a
   `DATA_ENCRYPTION_KEY` fica separada do backup; perdê-la = perder os
   dados criptografados. Após a migração do JSON legado, apagar
   `db.json.migrated` (texto puro) com segurança, só depois de confirmar
   o SQLite íntegro.
7. **Regra de ouro:** software sem backup verificado, sem healthcheck e
   sem rollback não entra em produção — independente de urgência.

## Regras de código (síntese)

- A `X-API-Key` do consulta.dev.br vive **somente no servidor**
  (`VIO_API_KEY`); o navegador nunca a recebe. O QR é lido no cliente
  (zxing-wasm); só o `payload_base64` trafega.
- Toda rota nova exige: ator resolvido (`requireUser` — sessão **ou** API key
  com escopos), validação Zod com limite de corpo (`readJson`), rate limit
  quando decodifica, e escopo por **`orgId`** em toda consulta/remoção.
  Gestão de equipe/chaves é sessão-only (admin); chaves `vfk_` nunca em código cliente.
- PII (e-mail, nome, CPF, documento, placa, Renavam, chassi, proprietário
  e campos de consultas) é criptografada em repouso — novos campos
  pessoais devem entrar no transform de `serializeState`/`deserializeState`
  em `src/lib/db.ts` e ter teste cobrindo "não está em claro no disco".
- Falhas são auditadas (coleção `consultas`), mas **sem PII em log**.
- OTP é fail-closed: sem segredo ou sem SMTP em produção, retorna erro —
  nunca logar o código.
- `X-Forwarded-For` só é confiável com `TRUSTED_PROXY_HOPS > 0`
  explicitamente configurado para o proxy real.

## Comandos

```bash
npm ci
cp .env.example .env        # VIO_API_KEY + SESSION_SECRET + DATA_ENCRYPTION_KEY
npm run dev                 # desenvolvimento
npm run security:check      # lint + typecheck + testes + build (obrigatório antes de deploy)
docker compose up --build   # produção local/Docker
```

## Antes de concluir qualquer entrega

- [ ] `npm run security:check` verde e `npm audit --omit=dev` sem vulnerabilidades altas
- [ ] Nenhum segredo/PII em diff, log, screenshot ou mensagem de commit
- [ ] Comportamento testado (unitário do novo código; smoke HTTP quando aplicável)
- [ ] Se houver deploy: backup verificado + healthcheck + rollback registrados

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
