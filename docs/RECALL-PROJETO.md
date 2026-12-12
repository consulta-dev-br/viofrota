# Projeto: recall.consulta.dev.br — API aberta de recalls de veículos

> Produto novo da Consulta.dev.br: consulta gratuita e aberta de campanhas de
> recall (SENACON/MJSP) por veículo, com busca por texto/chassi **e scan do
> CRLV-e** (Autofill). Consumida pelo **viofrota** pelo executor **A052**.
> Desenho para outra LLM implementar sobre a base do `zuri-vio`.

## 1. Por quê

- O consulta.dev.br já decodifica CRLV-e (placa, RENAVAM, chassi, modelo/ano).
  "Este veículo está em recall?" é a pergunta seguinte natural — especialmente
  para frotas, locadoras e transportadoras.
- Recurso **gratuito e aberto** = vitrine/SEO/backlinks e porta de entrada
  para o decode pago (Pro/Enterprise). Custo marginal: cache + rate limit.
- O viofrota ganha o A052 sem scraping: consome esta API como fonte.

## 2. Fonte de dados (única oficial viável hoje)

**SENACON/MJSP — planilha pública de processos de recall**, publicada no gov.br
(página Defesa do Consumidor):
`https://www.gov.br/mj/pt-br/assuntos/seus-direitos/consumidor/escola-nacional-endc/RECALLS_SENACON_MJSP_2024.xlsx`

Verificado em 12/12/2026: 2.155 linhas (1999–2024), 1.470 de veículos.
Colunas: `Classificação | Ano do Protocolo | Fornecedor | Objeto | Defeito`.

Limitações que o produto deve declarar na tela e na API:
- é uma **planilha estática** (sem API de atualização); protocolos até 2024 na edição atual;
- sem faixa de chassis estruturada — chassis só quando citados no texto do defeito;
- "ano do protocolo" ≠ ano do veículo.

O antigo `portal.mj.gov.br/recall` está fora do ar (connection reset) — **não usar**.

## 3. Importação (backend consulta.dev.br)

- Script `scripts/import-recall-senacon.mjs` (ou job admin): baixa o `.xlsx`
  da URL oficial, lê com SheetJS/`xlsx` (devDependency), normaliza e grava na
  base do produto (SQLite do zuri-vio, nova coleção/tabela `recall_campaigns`).
- Campos por campanha: `id, classification, protocolYear, supplierRaw, supplierNorm,
  objectRaw, defect, modelTokens[], yearsMentioned[], chassisMentioned[], sourceUrl, importedAt, baseVersion`.
- Extração determinística: anos `20\d\d` do objeto; chassis regex `\b[0-9A-HJ-NPR-Z]{17}\b`
  do objeto+defeito; tokens de modelo removendo stopwords ("veículos", "modelo", "produzidos"…).
- Reimportação é idempotente (chave: fornecedor+objeto+ano+hash do defeito) e
  registra `baseVersion` (data da planilha/URL) — exibida em toda resposta.
- Manutenção: reimportar quando a SENACON publicar nova edição; nunca raspar sites de montadoras.

## 4. API pública (gratuita e aberta)

Base: `https://recall.consulta.dev.br` (mesma app `zuri-vio`, vhost/subdomínio).

### `GET /api/v1/recall/check?chassi=&marca=&modelo=&ano=`
### `POST /api/v1/recall/check` `{ "chassi": "...", "marca": "...", "modelo": "...", "ano": 2023 }`

- **Sem chave** no nível gratuito, com rate limit por IP (proposta: 60/dia/IP;
  chave Pro = limite maior) + `Cache-Control` público curto.
- Resposta (sempre com abrangência da base — nunca "sem recall" absoluto):

```json
{
  "query": { "chassi": "1FTFW1E56PFB29354", "marca": "Ford", "modelo": "F-150", "ano": 2023 },
  "coverage": { "source": "SENACON/MJSP", "baseVersion": "RECALLS_SENACON_MJSP_2024", "protocolsThrough": 2024 },
  "matches": [
    {
      "confidence": "exact_chassis | model_year | model_only",
      "campaign": { "protocolYear": 2024, "supplier": "Ford Motor Company Brasil Ltda.", "object": "Veículos Ford F-150, modelo 2023…", "defect": "…" },
      "sourceUrl": "https://www.gov.br/…defesa-do-consumidor"
    }
  ],
  "summary": "1 correspondência exata por chassi nesta base. Confirme na montadora."
}
```

### Regras de match (conservadoras — segurança em primeiro lugar)

1. **exact_chassis**: chassi consultado ∈ `chassisMentioned` → confiança alta.
2. **model_year**: montadora normalizada casa (alias VW=Volkswagen, GM=Chevrolet…)
   **e** modelo (token principal) casa **e** ano do veículo ∈ `yearsMentioned` (ou ano ausente no texto).
3. **model_only**: montadora + modelo sem ano → candidato de confiança baixa, texto obrigatório "confirme na montadora".
4. Sem match: `matches: []` + `summary` declarando a abrangência da base.
   Nunca retornar "veículo sem recall" como fato.

Normalização: remover acentos/caixa, tabela de aliases de fornecedores, tokens
de modelo comparados por inclusão (objeto contém o modelo consultado ou vice-versa).

### Demais contratos

- Erro padrão do produto: `{success:false, error, code}` (401/403/404/409/422/429 conforme o caso).
- `GET /api/v1/recall/stats` → total de campanhas, faixas de ano, data da base (para a landing e observabilidade).
- OpenAPI/docs em `/docs` (página pública), CORS liberado para widgets de terceiros com atribuição.
- Atribuição obrigatória na UI/resposta: "Fonte: SENACON/MJSP (gov.br)".

## 5. Front-end recall.consulta.dev.br

Landing + consulta em `/`:
- Formulário: **Chassi (17)**, marca, modelo, ano — botão "Consultar recall".
- **Scan do CRLV-e** (o diferencial): botão "Ler CRLV-e com câmera" usando o
  **Consulta Autofill** já existente no produto (componente embed `/v1` +
  scanner local): lê o QR, decodifica pelo backend (chave só no servidor,
  rota proxy com rate limit/Cap) e **preenche chassi/marca/modelo/ano** do
  formulário; usuário confere e consulta.
- Resultado: cartões por campanha (confiança, fornecedor, objeto, defeito,
  link da fonte) + selo da abrangência da base.
- PT-BR, mobile-first, acessível (labels/foco), sem PII em log/analytics.

## 6. Consumo pelo viofrota (necessidades deste lado)

Implementar no viofrota **depois** que a API estiver no ar:

- `RECALL_API_URL` (default `https://recall.consulta.dev.br`) e `RECALL_API_KEY` opcional (nível Pro).
- `lib/recall-client.ts`: `checkRecall({chassi, marcaModelo, anoFabricacao})` →
  `{matches, coverage}` com timeout 8s e cache por chassi+baseVersion em memória/DB.
- **Executor A052** (`entity: vehicle`): métrica `recall_exact_matches` /
  `recall_model_matches` da API; falha de rede → `insufficient_data` (nunca "sem recall").
  Ocorrência cita a campanha, a confiança e a fonte na evidência.
- Ficha do veículo na UI de Frota: selo "Recall: N correspondências (base SENACON 2024)"
  com link; MCP: tool `viofrota.check_recall {vehicle_id}`.
- Chassi vem do decode do CRLV-e (já coletado) ou do cadastro manual.

## 7. Aceite

- [ ] Importador roda sobre a planilha oficial e deduplica reimportações
- [ ] `/api/v1/recall/check` GET/POST sem chave, com rate limit e abrangência declarada
- [ ] Match por chassi exato, modelo+ano e modelo-only com confianças distintas; sem match nunca afirma "sem recall"
- [ ] Landing com busca manual **e scan de CRLV-e via Autofill** preenchendo o formulário
- [ ] Docs/OpenAPI públicos + atribuição SENACON visível
- [ ] `npm run security:check` verde no zuri-vio; testes do match (alias, acento, fronteiras) e do importador
- [ ] viofrota consome via A052 com fallback `insufficient_data` (testado com API fora do ar)
