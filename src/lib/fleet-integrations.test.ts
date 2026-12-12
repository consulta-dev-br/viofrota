import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cookies } from "next/headers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "./db";

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
      set: (name: string, value: string) => void store.set(name, value),
      delete: (name: string) => void store.delete(name),
    }),
  };
});

import { POST as createVehicle } from "@/app/api/v1/frota/veiculos/route";
import { POST as ingestTelemetry, GET as telemetryLatest } from "@/app/api/v1/telemetry/route";
import { POST as whatsappWebhook } from "@/app/api/v1/whatsapp/webhook/route";
import { POST as generateInvoice, GET as billingList } from "@/app/api/v1/billing/route";
import { POST as registerPayment } from "@/app/api/v1/billing/payments/route";
import { PATCH as patchMotorista } from "@/app/api/v1/motoristas/route";
import { POST as createAutomation, PATCH as automationAction } from "@/app/api/v1/frota/automacoes/route";

const WH_SECRET = "whatsapp-test-secret-123456";

let dataDir: string;
let vehicleSeq = 0;

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-int-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";
  process.env.WHATSAPP_WEBHOOK_SECRET = WH_SECRET;
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function loginAs(email: string) {
  const user = (await db.getUserByEmail(email)) ?? (await db.createUser(email));
  const token = await db.createSession(user.id);
  const jar = await cookies();
  jar.set("vf_session", token);
  const org = await db.getOrCreatePersonalOrg(user);
  return { user, org };
}

function req(url: string, body?: unknown, method = "POST", headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", origin: "http://localhost", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function makeVehicle(email: string) {
  const { user, org } = await loginAs(email);
  vehicleSeq += 1;
  const res = await createVehicle(req("/api/v1/frota/veiculos", {
    placa: `INT${vehicleSeq}X${20 + vehicleSeq}`,
    renavam: `RENINT${vehicleSeq}`,
    marcaModelo: "VW / GOL",
    proprietario: "Empresa Integra",
    tankCapacityL: 55,
    odometerKm: 1000,
  }));
  expect(res.status).toBe(201);
  return { user, org, vehicle: (await res.json()).veiculo };
}

async function activateAndRun(templateId: string, scopeVehicleId?: string) {
  const created = await createAutomation(req("/api/v1/frota/automacoes", { templateId, scopeVehicleId }));
  const auto = (await created.json()).automacao;
  const approval = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "request_approval" }))).json();
  await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "activate", token: approval.approval.token }));
  const runBody = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "run" }))).json();
  return runBody.run;
}

function whatsappReq(body: unknown, signWithSecret = true): Request {
  const raw = JSON.stringify(body);
  const signature = "v1=" + crypto.createHmac("sha256", signWithSecret ? WH_SECRET : "errado").update(raw).digest("hex");
  return new Request("http://localhost/api/v1/whatsapp/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-whatsapp-signature": signature },
    body: raw,
  });
}

describe("telemetria", () => {
  it("ingere idempotente, lista última posição e A104/A105 detectam", async () => {
    const { vehicle } = await makeVehicle("tele@int.com");
    const payload = {
      events: [{
        vehicleId: vehicle.id,
        deviceId: "DEV-1",
        occurredAt: new Date(Date.now() - 45 * 60_000).toISOString(),
        lat: -23.55,
        lng: -46.63,
        speedKmh: 125,
        ignition: true,
        externalId: "evt-1",
      }],
    };
    const first = await ingestTelemetry(req("/api/v1/telemetry", payload));
    expect(first.status).toBe(201);
    expect((await first.json()).accepted).toBe(1);

    const again = await ingestTelemetry(req("/api/v1/telemetry", payload));
    const againData = await again.json();
    expect(againData.duplicates).toBe(1);
    expect(againData.accepted).toBe(0);

    const latest = await (await telemetryLatest(req("/api/v1/telemetry", undefined, "GET"))).json();
    expect(latest.latest[0].vehicleId).toBe(vehicle.id);
    expect(latest.latest[0].staleMinutes).toBeGreaterThanOrEqual(44);

    const a104 = await activateAndRun("A104", vehicle.id);
    expect(a104.results[0].result).toBe("matched");
    const a105 = await activateAndRun("A105", vehicle.id);
    expect(a105.results[0].result).toBe("matched");
    expect(a105.results[0].metrics.max_speed_7d).toBe(125);
  });
});

describe("WhatsApp sandbox", () => {
  it("assinatura inválida é 401; fluxo em 2 etapas registra abastecimento com protocolo", async () => {
    const { user, org, vehicle } = await makeVehicle("wpp@int.com");
    const driver = await db.saveMotorista({
      orgId: org.id, userId: user.id, nome: "Motorista Zap", cpf: "52998224725", dataNascimento: "15/03/1990",
      documento: "321", tipoDocumento: "cnh", payloadHash: "h-wpp",
    });
    await db.updateVeiculo(org.id, vehicle.id, { motoristaId: driver.id });
    const patched = await patchMotorista(req("/api/v1/motoristas", { id: driver.id, phone: "+5511999998888" }, "PATCH"));
    expect(patched.status).toBe(200);

    const bad = await whatsappWebhook(whatsappReq({ from: "+5511999998888", text: "Abasteci R$280, 45.320 km", messageId: "wamid-bad" }, false));
    expect(bad.status).toBe(401);

    const step1 = await (await whatsappWebhook(whatsappReq({ from: "+5511999998888", text: "Abasteci R$280, 45.320 km", messageId: "wamid-1" }))).json();
    expect(step1.reply).toContain("Quantos litros");

    const step2 = await (await whatsappWebhook(whatsappReq({ from: "+5511999998888", text: "45L cheio", messageId: "wamid-2" }))).json();
    expect(step2.protocol).toBeTruthy();

    const entries = await db.listFuelEntries(org.id, vehicle.id);
    expect(entries).toHaveLength(1);
    expect(entries[0].totalCents).toBe(28000);
    expect(entries[0].liters).toBe(45);
    expect(entries[0].odometerKm).toBe(45320);
    expect(entries[0].source).toBe("whatsapp");

    const dup = await (await whatsappWebhook(whatsappReq({ from: "+5511999998888", text: "45L cheio", messageId: "wamid-2" }))).json();
    expect(dup.deduplicated).toBe(true);
    expect(await db.listFuelEntries(org.id, vehicle.id)).toHaveLength(1);
  });

  it("número sem motorista recebe orientação, sem criar lançamento", async () => {
    const res = await (await whatsappWebhook(whatsappReq({ from: "+5511800000000", text: "oi", messageId: "wamid-x" }))).json();
    expect(res.reply).toContain("não reconhecido");
  });
});

describe("billing", () => {
  it("gera fatura idempotente do período e baixa pagamento idempotente", async () => {
    const { org } = await makeVehicle("billing@int.com");
    const gen1 = await generateInvoice(req("/api/v1/billing", { period: "2026-12" }));
    const inv = (await gen1.json()).fatura;
    expect(inv.amountCents).toBe(inv.activeVehicles * 3000);

    const gen2 = await (await generateInvoice(req("/api/v1/billing", { period: "2026-12" }))).json();
    expect(gen2.idempotent).toBe(true);
    expect(gen2.fatura.id).toBe(inv.id);

    const pay1 = await registerPayment(req("/api/v1/billing/payments", {
      subscriptionId: inv.id,
      amountCents: inv.amountCents,
      externalRef: "pix-123",
    }));
    expect(pay1.status).toBe(201);
    const pay2 = await (await registerPayment(req("/api/v1/billing/payments", {
      subscriptionId: inv.id,
      amountCents: inv.amountCents,
      externalRef: "pix-123",
    }))).json();
    expect(pay2.idempotent).toBe(true);

    const list = await (await billingList(req("/api/v1/billing", undefined, "GET"))).json();
    expect(list.summary.balanceCents).toBe(0);
    expect(list.subscriptions[0].status).toBe("paid");
    expect(org.id).toBeTruthy();
  });
});
