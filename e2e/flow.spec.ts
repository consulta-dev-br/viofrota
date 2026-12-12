import path from "node:path";
import { expect, test } from "@playwright/test";

const FIXTURE = path.join(process.cwd(), "e2e", "fixtures", "qr-cnh-vencendo.png");
const CONTROL = "http://127.0.0.1:4026";

test("fluxo completo: login OTP → scan da CNH → cadastro com foto → histórico → vencimento → chave MCP", async ({ page, request }) => {
  // 1) Login passwordless capturando OTP do SMTP fake
  await page.goto("/auth");
  await page.getByLabel("E-mail").fill("e2e@exemplo.com");
  await page.getByRole("button", { name: "Receber código" }).click();

  let code: string | null = null;
  await expect
    .poll(async () => {
      const res = await request.get(`${CONTROL}/last-code`);
      const data = await res.json();
      code = data.code;
      return code;
    }, { timeout: 30_000 })
    .toBeTruthy();

  await page.getByLabel("Código de 6 dígitos").fill(code!);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Resumo" })).toBeVisible();

  // 2) Scan do QR da CNH (vencendo em 30 dias) → motorista cadastrado com foto
  await page.goto("/dashboard/motoristas");
  await page.locator('input[type="file"]').setInputFiles(FIXTURE);
  await expect(page.getByText("Maria E2E", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/cadastrado\(a\) com sucesso/)).toBeVisible();

  // 3) Histórico de consultas registra a leitura
  await page.goto("/dashboard/consultas");
  await expect(page.getByText("CNH Digital").first()).toBeVisible();

  // 4) Alerta de vencimento aparece (30 dias → CRÍTICO)
  await page.goto("/dashboard/vencimentos");
  await expect(page.getByText("Maria E2E", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("CRÍTICO")).toBeVisible();

  // 5) Chave de API criada na UI funciona no MCP (agente externo)
  await page.goto("/dashboard/api-keys");
  await page.getByLabel("Nome da integração/agente").fill("agente-e2e");
  await page.getByRole("button", { name: "Criar chave" }).click();
  await expect(page.getByText("Sua nova chave")).toBeVisible();
  const keyText = await page.locator("code", { hasText: /^vfk_/ }).first().innerText();
  const apiKey = keyText.trim();
  expect(apiKey.startsWith("vfk_")).toBe(true);

  const mcpInit = await request.post(`${page.url().replace(/\/dashboard.*$/, "")}/api/v1/mcp`, {
    headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
    data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
  });
  const initBody = await mcpInit.json();
  expect(initBody.result.serverInfo.name).toBe("viofrota");

  const tools = await request.post(`${page.url().replace(/\/dashboard.*$/, "")}/api/v1/mcp`, {
    headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
    data: { jsonrpc: "2.0", id: 2, method: "tools/list" },
  });
  const toolsBody = await tools.json();
  expect(toolsBody.result.tools.map((t: { name: string }) => t.name)).toContain("viofrota.create_motorista");
});
