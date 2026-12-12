# Status de implementação do pacote SaaS_Gestao_Frotas (2026-12-12)

## Entregue e testado
- Fundação D1/D3 já existente no viofrota: multi-tenant (orgs, papéis admin/operator/viewer, convites), sessão OTP, SQLite/Postgres por linhas criptografadas, webhooks HMAC com fila durável, API keys com escopos, MCP + cartão A2UI, Allure 3, E2E Playwright.
- Domínio: veículos (manual + CRLV, placa única), condutores (CNH/CIN via QR), medições via abastecimento, abastecimento idempotente com ciclo cheio/parcial, despesas em centavos com rateio, documentos com alertas 90/60/30/15/7/1, planos de manutenção (km/data) e OS, ocorrências com transições/evidência, reservas sem sobreposição, viagens, checklists com falha crítica, pneus + movimentos, estoque por movimentos (saldo nunca negativo por política), multas com prazos, sinistros, telemetria (ingestão idempotente + últimas posições), WhatsApp sandbox (conversa de abastecimento em etapas, HMAC + dedup), billing ledger (fatura mensal por veículo ativo idempotente, pagamentos idempotentes).
- Executores de automação implementados (tipados, com preview/aprovação/dedup): A001, A002, A003, A004, A005, A006, A007, A008, A009, A010, A011, A012, A013, A014, A015, A016, A017, A018, A019, A020, A021, A022, A023, A024, A025, A026, A027, A028, A029, A030, A031, A032, A033, A034, A035, A036, A037, A038, A039, A040, A041, A042, A043, A044, A045, A046, A047, A048, A049, A050, A051, A053, A054, A055, A056, A057, A058, A059, A060, A061, A062, A063, A064, A065, A066, A067, A068, A069, A070, A071, A072, A073, A074, A075, A076, A077, A078, A079, A080, A081, A082, A083, A084, A085, A086, A087, A088, A089, A090, A091, A092, A093, A094, A095, A096, A097, A098, A099, A100, A101, A102, A103, A104, A105, A106, A107, A108, A109, A110, A111, A112, A113, A114, A115, A116, A117, A118, A119, A120 (119 executores).
- MCP: ferramentas de leitura/escrita de documentos, frota, abastecimento, telemetria, billing, ocorrências e cartão A2UI.

## Bloqueado por integração externa (único executor restante)
- **A052 (recall identificado)**: depende de consulta autorizada a base externa de recalls — não há fonte/feed configurado. As demais regras usam dados declarados na plataforma (preço de referência configurável na condição em A003, comprovante declarado em A014/A091, cerca virtual pela base do veículo em A107), sem afirmar integração real com ANP/OCR/cartões.
- **Projeto do produto-fonte criado:** [`../RECALL-PROJETO.md`](../RECALL-PROJETO.md) (recall.consulta.dev.br, API aberta sobre a base SENACON/MJSP) + [`../PROMPT-RECALL-IMPLEMENTACAO.md`](../PROMPT-RECALL-IMPLEMENTACAO.md) para outra LLM implementar no zuri-vio.

## Dependem de contas/credenciais do operador (testes finais ao vivo) — ⏸️ PAUSADO

> **Decisão do operador (12/12/2026): esta etapa fica parada** até as credenciais
> serem disponibilizadas. Detalhes, checklist de retomada e substitutos atuais:
> [`TESTES-AO-VIVO.md`](TESTES-AO-VIVO.md).
- ChatGPT/MCP externo real (conta + workspace com MCP custom liberado)
- WhatsApp oficial Meta (Cloud API, templates e opt-in) — hoje sandbox HMAC/dedup
- Rastreador/GPS real (device + credenciais; adapter e replay sintético prontos)
- Gateway de pagamento (billing hoje é ledger interno com baixa manual idempotente)
- OAuth/OIDC de provedores externos (foundation OTP/sessão própria pronta)

## Fora do MVP (spec)
TMS/roteirização avançada, hardware próprio, decisões financeiras/disciplinares autônomas.
