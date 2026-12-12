# Auditoria técnica — viofrota

**Data:** 2026-12-11  
**Escopo:** código-fonte em `/Users/tony/Documents/ChatGPT/viofrota`, commits até `e9e5590`, mais smoke local do build de produção.  
**Modo:** relatório (sem correções de código nesta rodada).  
**Não testado:** consulta real à API do consulta.dev.br com QR/PII reais, navegadores/dispositivos físicos, carga, acessibilidade automatizada completa e produção pública. Não há nota/conformidade certificada.

## Correções aplicadas (2026-12-11)

| ID | Status após correção | Observação |
|---|---|---|
| B1 | Corrigido (2026-12-12) | Retenção por prazo/teto por usuário; exclusão em cascata + poda de fotos. **Criptografia em repouso (AES-256-GCM)** dos campos de PII no SQLite e das fotos em disco (`DATA_ENCRYPTION_KEY` obrigatória em produção). |
| B2 | Corrigido | `hashOtp` falha em produção sem segredo; OTP nunca é logado em produção e a falta de SMTP retorna erro (503) em vez de expor o código. |
| B3 | Corrigido (2026-12-12) | **SQLite (node:sqlite, WAL, `BEGIN IMMEDIATE`, busy_timeout)** substitui o JSON: escrita transacional segura entre processos no mesmo disco, migração automática do `db.json` legado (arquivado como `db.json.migrated`). Parse inválido continua falhando fechado. |
| B4 | Corrigido | `X-Forwarded-For`/`x-real-ip` só são confiáveis com `TRUSTED_PROXY_HOPS > 0` explicitamente configurado. |
| H1 | Corrigido | Headers `nosniff`, frame denial, referrer, permissions, CSP e HSTS (produção) em todas as rotas. |
| H2 | Corrigido | Mutações autenticadas conferem `Origin` same-host quando presente (`assertSameOrigin`), mantendo `SameSite=Strict`. |
| H3 | Corrigido | Rate limit verifica todas as regras antes de incrementar qualquer uma; removida a segunda cota sem efeito no `/decode`. |
| H4 | Corrigido (inspeção) | Labels associadas por `htmlFor`/`id`; modal com `role="dialog"`, foco inicial, `Escape` e restauração de foco. Sem teste com leitor de tela. |
| M1 | Corrigido | Foto só é persistida/servida se tiver assinatura PNG válida; resposta com `nosniff`. |
| M2 | Corrigido | Retenção por usuário + prazo, não mais global. |
| M3 | Corrigido | `limit` inválido volta para 50 (inteiro positivo, teto 200). |

Verificação pós-correção: `npm run security:check` verde (lint, typecheck, **13 testes**, build), `npm audit` 0 vulnerabilidades, smoke de produção confirmando headers e OTP fail-closed sem SMTP (503).

## Resumo executivo

O gate local passou (`npm run security:check`, saída 0) e `npm audit --omit=dev --audit-level=high` retornou 0 vulnerabilidades. O smoke em `http://127.0.0.1:3100` confirmou `GET /api/health` 200, `/` 200 e `/dashboard` 307 para `/auth?next=/dashboard`.

**Não recomendo receber PII/fotos reais em produção antes de corrigir os bloqueadores B1–B4.** Os achados abaixo são confirmados quando marcados como **Confirmado**; inferências de exploração em infraestrutura específica são **Hipótese**.

---

## Bloqueadores

### B1 — PII e fotos reais ficam em claro, sem retenção nem cascade de exclusão
- **Status:** Confirmado
- **Prioridade:** Bloqueador
- **Evidência:** `src/lib/db.ts` grava `consultas.campos` com os campos completos do documento e `photoFile`; `src/lib/photos.ts` grava PNG em `.data/photos/`. `consultas` só é cortada em 2.000 registros globais (`db.ts:371-372`), sem prazo por registro. `deleteMotorista`/`deleteVeiculo` apenas removem o item da própria coleção (`db.ts:300-306`, `327-333`): não apagam foto nem consultas relacionadas. Não existe `unlink`/`rmSync` para fotos.
- **Impacto:** ampliação desnecessária de exposição/tempo de retenção de dados pessoais; exclusão pedida pelo usuário pode não eliminar cópias em auditoria/fotos.
- **Correção sugerida:** criptografia em repouso ou armazenamento externo com acesso auditado; política de retenção por finalidade; ao excluir, remover registro, consultas e arquivo (ou anonimizar), com teste cobrindo os três destinos.

### B2 — Falha de configuração pode expor OTP ou enfraquecer seu hash
- **Status:** Confirmado
- **Prioridade:** Bloqueador
- **Evidência:** `src/lib/security.ts:31-33` usa o fallback fixo `"viofrota-dev-secret"` quando `OTP_HASH_SECRET` e `SESSION_SECRET` estão ausentes. `src/lib/mail.ts:47-55` imprime `console.info("[otp] ... → código")` incondicionalmente quando SMTP não está configurado (o aviso é que é pulado em produção, mas o log do código não é).
- **Impacto:** em deploy direto sem segredo, quem obtém o banco pode brute-forçar o espaço de 1 milhão de códigos contra HMAC com segredo público; logs compartilham credenciais temporárias. O Docker Compose exige `SESSION_SECRET`, mas não protege todos os modos de execução.
- **Correção sugerida:** fail-closed em produção se faltar segredo/SMTP; nunca logar OTP fora de um modo explícito de desenvolvimento; separar segredo de OTP do segredo de sessão.

### B3 — Banco JSON pode perder dados por corrupção ou concorrência
- **Status:** Confirmado (estrutural)
- **Prioridade:** Bloqueador para operação multiusuário
- **Evidência:** `loadDB()` captura qualquer erro de leitura/parse e devolve `EMPTY` (`db.ts:126-134`); qualquer `saveDB` seguinte sobrescreve o arquivo. Cada operação faz load-modify-save sem lock e usa sempre o mesmo temporário `db.json.tmp` (`db.ts:136-142`).
- **Impacto:** arquivo temporariamente corrompido/ilegível pode virar perda total na próxima escrita; escritas concorrentes em um mesmo processo podem se sobrescrever.
- **Correção sugerida:** não retornar vazio em erro que não seja `ENOENT`; backup/versionamento antes de substituir; lock intraprocesso e arquivo temporário único; migrar para SQLite/Postgres se houver mais de uma instância/usuário simultâneo.

### B4 — IP do cliente pode ser forjado ou mal identificado atrás de proxy
- **Status:** Confirmado (lógica), exploração depende da topologia
- **Prioridade:** Bloqueador antes de exposição pública
- **Evidência:** `getClientIp()` aceita `x-forwarded-for` e, com `TRUSTED_PROXY_HOPS=0` (default), usa o **último** elemento (`request-security.ts:52-60`). `TRUSTED_PROXY_HOPS` não aparece no `docker-compose.yml` nem como instrução obrigatória no `.env.example`.
- **Impacto:** sem proxy confiável, cabeçalho forjado pode rotacionar a “identidade” e enfraquecer rate limits por IP; atrás de proxy sem configuração, usuários podem compartilhar o IP do proxy e sofrer bloqueio coletivo.
- **Correção sugerida:** só confiar em `X-Forwarded-For` quando o hop for explicitamente configurado para a topologia; documentar e validar no boot; preferir IP observado pelo servidor/proxy confiável.

---

## Achados altos

### H1 — Sem headers de segurança na aplicação
- **Status:** Confirmado por código e smoke local
- **Prioridade:** Alta
- **Evidência:** `next.config.mjs:1-7` só define `output` e `poweredByHeader:false`. No smoke, `/api/health` devolveu apenas `cache-control`, `content-type` e headers do servidor — sem CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy` ou frame controls.
- **Impacto:** menos defesa contra clickjacking/MIME sniffing e ausência de política explícita do navegador.
- **Correção sugerida:** adicionar headers conservadores por rota (em especial `nosniff`, frame denial/ancestors, referrer e HSTS em HTTPS); introduzir CSP em modo report-only antes de bloquear, por causa dos scripts/WASM do Next/zxing.

### H2 — Mutações autenticadas sem checagem de origem/CSRF dedicada
- **Status:** Confirmado (ausência), explorabilidade depende de navegador/subdomínio
- **Prioridade:** Alta
- **Evidência:** `readJson()` valida método de conteúdo/tamanho/schema, mas não `Origin`/`Referer` (`request-security.ts:14-50`). As rotas `POST`/`DELETE` confiam no cookie de sessão. Há `sameSite:"strict"` (`auth.ts:19`), mitigação relevante, mas não é uma segunda camada.
- **Impacto:** bugs de SameSite, subdomínios ou clientes não-navegador reduzem a proteção.
- **Correção sugerida:** exigir origem same-origin quando `Origin` estiver presente em mutações autenticadas; manter SameSite strict.

### H3 — Rate limit tem efeitos colaterais e compartilha a corrida do JSON
- **Status:** Confirmado
- **Prioridade:** Alta
- **Evidência:** `consumeRateLimits` incrementa regras não bloqueadas mesmo quando outra regra nega (`db.ts:247-275`) e salva o DB inteiro a cada chamada. Em `/api/v1/decode`, a segunda checagem de sucesso consome uma cota separada e ignora `allowed` (`decode/route.ts`).
- **Impacto:** comportamento de limite difícil de prever; sob concorrência, contadores podem ser perdidos pela sobrescrita do arquivo.
- **Correção sugerida:** implementar consumo transacional/verificar antes de incrementar; usar contador atômico no novo armazenamento.

### H4 — Acessibilidade básica incompleta no painel
- **Status:** Confirmado por inspeção de código; não testado com leitor de tela
- **Prioridade:** Alta para uso público
- **Evidência:** inputs de placa/idade usam `<label>` sem `htmlFor`/`id` correspondente (`veiculos/page.tsx`, `checkin/page.tsx`); login depende de placeholder; o modal de consultas (`consultas/page.tsx`) não usa semântica de dialog, foco inicial/retorno, `Escape` ou armadilha de foco.
- **Impacto:** leitores de tela e teclado podem não associar rótulos nem operar o modal de forma previsível.
- **Correção sugerida:** associar rótulos, foco gerenciado, `Escape`, `role="dialog"`/`aria-modal` e testar com teclado/leitor de tela.

---

## Achados médios

### M1 — Foto é servida pelo nome previsível após autenticação, sem validação de conteúdo
- **Status:** Confirmado
- **Prioridade:** Média
- **Evidência:** nome é `<userId>_<payloadHash>.png` (`photos.ts:24-31`); a rota exige sessão e prefixo do dono, mas o conteúdo Base64 não é validado como PNG e a resposta não traz `nosniff` (ver H1).
- **Impacto:** exposição aumenta se `userId`/`payloadHash` vazarem em logs/sessões; conteúdo malformado pode ser interpretado pelo navegador de forma inesperada.
- **Correção sugerida:** validar assinatura/tamanho do PNG; servir com `nosniff` e `Content-Disposition: inline` explícito; considerar ID opaco adicional.

### M2 — Retenção global de consultas permite um tenant expulsar os outros
- **Status:** Confirmado
- **Prioridade:** Média
- **Evidência:** o corte em 2.000 é global, não por usuário/instalação (`db.ts:370-372`).
- **Impacto:** um usuário ativo pode apagar auditoria antiga de outros usuários.
- **Correção sugerida:** retenção por usuário e/ou por prazo, nunca apenas por volume global.

### M3 — Limite de `consultas` não sanitiza entrada não numérica de forma explícita
- **Status:** Confirmado
- **Prioridade:** Média/baixa
- **Evidência:** `Number(searchParams.get("limit") || 50)` pode gerar `NaN`; `listConsultas` faz `Math.min(limit,200)`, que preserva `NaN`, e `slice(0, NaN)` tende a lista vazia.
- **Impacto:** retorno vazio silencioso para `?limit=abc`.
- **Correção sugerida:** validar inteiro positivo com fallback e teto explícitos.

### M4 — Erros internos e falhas são registrados só no DB quando já há contexto
- **Status:** Hipótese operacional
- **Prioridade:** Média
- **Evidência:** em pontos de captura, `saveConsulta` só ocorre quando `user` já foi resolvido; falhas antes da autenticação/parse dependem de `errorResponse`. É aceitável, mas não deve ser vendido como “auditoria de tudo” sem qualificar o ponto de início.
- **Impacto:** lacunas de observabilidade em abuso pré-autenticação.
- **Correção sugerida:** log estruturado sem PII para rejeições de borda + métricas de erro por código.

---

## Pontos positivos verificados

- Gate local completo passou: lint, typecheck, 6 testes, build (20 rotas).
- `npm audit --omit=dev --high`: 0 vulnerabilidades encontradas.
- Smoke local: health 200, home 200, dashboard protegido com 307 para login.
- Queries/remoções de negócio filtram por `userId` da sessão.
- Foto exige sessão e prefixo do dono; suporta isolamento entre usuários no caminho comum.
- Chave da API externa fica no servidor; QR é lido no navegador e só o payload é enviado.
- `readJson` limita corpo, exige JSON e valida com Zod.
- Segredos e `.data/` estão fora do Git; Docker roda como usuário `node`.

## Cobertura e limites

- **Confirmado:** leitura de código, gate automatizado, auditoria de dependências, smoke HTTP local.
- **Não testado:** fluxo real com CNH/CIN/CRLV, câmera em aparelho físico, leitores de tela, performance/Lighthouse, pentest, recuperação de backup, deploy atrás do proxy real, comportamento multi-instância.
- Nenhum dado pessoal real foi usado nesta auditoria.
