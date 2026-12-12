# Autofill no viofrota — projeto cadastrado

- **Projeto**: `viofrota-local` (ID público `pub_bfa6496091fa4c8a80d726d79e413f85`)
- **Conta**: autofill@consulta.dev.br (tenant Consulta Autofill interna)
- **Origem autorizada**: `https://localhost:3000` — a API de projetos só aceita
  origem HTTPS exata (HTTP só em localhost *fora* de produção; em produção,
  `http://localhost:3000` é rejeitado com "A origem não está autorizada…").
- **Documentos**: CNH-e, CRLV-e, CIN · **Foto**: permitida · **Apresentação**: compacta
- **Credenciais servidor** (em `.env.local`, fora do Git): `AUTOFILL_API_KEY`
  (chave `viofrota-autofill` dessa conta) + `AUTOFILL_PROJECT_ID` acima.
  A chave de decode direta (`VIO_API_KEY`, conta contato@) continua separada.

## Para o embed funcionar (próxima etapa)

1. Servir o viofrota em **HTTPS** na origem cadastrada (mkcert em localhost
   ou domínio real) — a página precisa ser `https://localhost:3000`.
2. Implementar a **ponte do parceiro** no viofrota, no padrão do
   `client-qr-scanner`/embed do consulta.dev.br:
   - `POST /api/consulta-autofill` (backend): cria sessão via
     `POST https://consulta.dev.br/api/v1/autofill/sessions` com a
     `AUTOFILL_API_KEY` + `Origin: https://localhost:3000`;
   - decode das sessões via `POST /api/v1/autofill/decode` (chave no servidor);
   - `POST /api/consulta-autofill/metrics` (funil opcional, sem PII).
3. Adicionar o componente/iframe do embed na página de Motoristas (ou campo
   específico) com `project-id=pub_bfa6…` e receber os campos confirmados
   para cadastrar/atualizar o motorista.

Enquanto isso, o scanner próprio (zxing-wasm local + decode direto) segue
funcionando sem o embed — inclusive em http://localhost:3000.
