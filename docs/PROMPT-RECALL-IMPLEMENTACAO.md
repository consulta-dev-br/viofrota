# Prompt para outra LLM — implementar o recall.consulta.dev.br

Cole o bloco abaixo no chat do agente que vai implementar (produto: **zuri-vio /
consulta.dev.br**). Especificação completa: `docs/RECALL-PROJETO.md` deste repo.

---

```
Você vai implementar um produto novo na base do consulta.dev.br (repositório
zuri-vio, Next.js 16 App Router + TypeScript + SQLite, login OTP, Cap,
rate limits, `npm run security:check`). Leia antes: AGENTS.md do repo,
README.md, docs/SECURITY_RUNBOOK.md e o guia de Next em
node_modules/next/dist/docs/. Não exponha segredos; tudo por .env.

PRODUTO: recall.consulta.dev.br — API aberta e gratuita de consulta de recalls
de veículos, com landing pública e scan de CRLV-e via Consulta Autofill.

FONTE DE DADOS (verificada em 12/12/2026):
Planilha oficial SENACON/MJSP publicada no gov.br:
https://www.gov.br/mj/pt-br/assuntos/seus-direitos/consumidor/escola-nacional-endc/RECALLS_SENACON_MJSP_2024.xlsx
Colunas: Classificação | Ano do Protocolo | Fornecedor | Objeto | Defeito.
~2.155 linhas (1.470 de veículos). NÃO usar portal.mj.gov.br/recall (fora do ar)
nem raspar sites de montadoras. Atribuir sempre "Fonte: SENACON/MJSP (gov.br)".

TAREFAS:
1) IMPORTADOR — script scripts/import-recall-senacon.mjs:
   baixa o xlsx oficial (URL configurável via env RECALL_SOURCE_URL), lê com o
   pacote `xlsx` (devDependency), normaliza (sem acento/caixa), extrai anos
   (20\d\d) e chassis (regex 17 chars) de Objeto+Defeito, gera modelTokens,
   e grava na coleção existente do produto (nova coleção recallCampaigns no
   padrão sqlite-state atual) com chave de dedup fornecedor+objeto+ano+hash(defeito).
   Reimportação idempotente. Registrar baseVersion (nome do arquivo/data).
2) API PÚBLICA:
   - GET /api/v1/recall/check?chassi=&marca=&modelo=&ano=
   - POST /api/v1/recall/check {chassi, marca, modelo, ano}
   Sem chave (rate limit por IP ~60/dia; com X-API-Key Pro, limite maior —
   reusar buildDecodeRateRules/rateKey existentes adaptados). Resposta:
   {query, coverage:{source:"SENACON/MJSP", baseVersion, protocolsThrough},
    matches:[{confidence, campaign:{protocolYear,supplier,object,defect}, sourceUrl}],
    summary} e erros no padrão {success:false,error,code}.
   - GET /api/v1/recall/stats (totais/faixas/data da base).
3) MATCH CONSERVADOR (testar fronteiras):
   - exact_chassis: chassi ∈ chassisMentioned → alta
   - model_year: montadora normalizada (aliases: VW=Volkswagen, GM=Chevrolet,
     Fiat=Mopar/FCA conforme fornecedor, Mercedes-Benz, etc.) + modelo por
     inclusão de token + ano ∈ yearsMentioned (ou ausente) → média
   - model_only: montadora+modelo sem ano → baixa, texto "confirme na montadora"
   - sem match: matches [] + summary declarando a abrangência. NUNCA afirmar
     "veículo sem recall". Nunca retornar PII nem stack trace.
4) FRONT (nova rota pública /, subdomínio recall.consulta.dev.br via vhost):
   landing PT-BR mobile-first com formulário (chassi/marca/modelo/ano) e botão
   "Ler CRLV-e com câmera" usando o Consulta Autofill já existente no produto
   (embed /v1 + scanner) para preencher o formulário a partir do QR do CRLV-e.
   A decodificação vai por rota proxy server-side (chave NUNCA no browser),
   com rate limit + Cap como no produto. Resultado em cartões por campanha com
   selo de confiança, fonte e abrangência da base. Labels/foco acessíveis.
5) DOCS/DESCOBERTA: página /docs com o contrato, exemplos curl, política de
   uso/atribuição e limites do nível gratuito.

TESTES OBRIGATÓRIOS (Vitest, mesmo padrão dos existentes):
- importador sobre fixture .xlsx sintético (extração de anos/chassis, dedup);
- match: alias VW, acentos, exact_chassis, model_year, model_only, fronteira
  ano ausente, sem match honesto, chassi inválido (422);
- rate limit do nível gratuito; rota proxy do scan sem vazar chave;
- isolamento: nenhum dado de outro chamador; logs sem PII/chassi completo.

ACEITE: npm run security:check verde (lint+typecheck+test+build+audit),
landing funcional com busca manual e scan de CRLV-e, API sem chave respondendo
com coverage da base SENACON, e resumo final listando arquivos criados/alterados.
Não publicar/deployar sem minha aprovação. Bom trabalho.
```

---

## Notas para quem for implementar (do lado viofrota)

O viofrota consome esta API assim que ela estiver no ar (ver `RECALL-PROJETO.md`
seção 6): cliente `lib/recall-client.ts`, executor **A052** no motor de
automações com fallback `insufficient_data` quando a API estiver fora, selo na
ficha do veículo e tool MCP `viofrota.check_recall`. Nenhuma mudança no viofrota
é necessária para o recall.consulta.dev.br nascer — ele é produto independente
(consume a base SENACON por sua conta).
