import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cookies } from "next/headers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "./db";
import { sha256 } from "./security";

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

import { POST as createVehicle, GET as listVehicles } from "@/app/api/v1/frota/veiculos/route";
import { POST as createFuel } from "@/app/api/v1/frota/abastecimentos/route";
import { POST as createExpense } from "@/app/api/v1/frota/despesas/route";
import { POST as createDocument } from "@/app/api/v1/frota/documentos/route";
import { GET as maintenance, POST as createMaintenance, PATCH as patchMaintenance } from "@/app/api/v1/frota/manutencao/route";
import { POST as createOccurrence, PATCH as patchOccurrence } from "@/app/api/v1/frota/ocorrencias/route";
import { POST as createReservation } from "@/app/api/v1/frota/reservas/route";
import { POST as createAutomation, PATCH as automationAction } from "@/app/api/v1/frota/automacoes/route";
import { GET as fleetReport } from "@/app/api/v1/reports/fleet/route";
import { GET as expiryAlerts } from "@/app/api/v1/alerts/vencimentos/route";
import { POST as mcpPost } from "@/app/api/v1/mcp/route";

let dataDir: string;

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-fleet-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";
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

let plateCounter = 0;
const PLATES = ["ABC1D23", "DEF4G56", "GHI7J89", "KLM2N34", "NOP5P67", "QRS8S90", "TUV3U12", "WXY4X56", "ZAB9C12", "CDE3F45"];

async function makeVehicle(email = "gestor@frota.com") {
  const { user, org } = await loginAs(email);
  const placa = PLATES[plateCounter++ % PLATES.length];
  const res = await createVehicle(
    req("/api/v1/frota/veiculos", {
      placa,
      renavam: "00123456789",
      chassi: "9BWZZZ377VT004251",
      marcaModelo: "FIAT / ARGO",
      proprietario: "Empresa Teste",
      tankCapacityL: 55,
      odometerKm: 1000,
    }),
  );
  expect(res.status).toBe(201);
  const data = await res.json();
  return { user, org, vehicle: data.veiculo };
}

describe("frota: veículos e abastecimento", () => {
  it("placa duplicada na organização retorna 409", async () => {
    const { vehicle } = await makeVehicle();
    expect(vehicle.placa).toBe("ABC1D23");
    const dup = await createVehicle(
      req("/api/v1/frota/veiculos", { placa: "ABC1D23", renavam: "999", marcaModelo: "VW / GOL", proprietario: "Outra" }),
    );
    expect(dup.status).toBe(409);
  });

  it("abastecimento idempotente por externalId, atualiza hodômetro e sinaliza tanque", async () => {
    const { org, vehicle } = await makeVehicle();
    const first = await createFuel(
      req("/api/v1/frota/abastecimentos", {
        vehicleId: vehicle.id,
        liters: 72,
        totalCents: 45000,
        fullTank: true,
        odometerKm: 1500,
        externalId: "nf-001",
      }),
    );
    const firstData = await first.json();
    expect(first.status).toBe(201);
    expect(firstData.overTank).toBe(true);
    expect(firstData.priceCentsPerLiter).toBe(625);

    const again = await createFuel(
      req("/api/v1/frota/abastecimentos", {
        vehicleId: vehicle.id,
        liters: 72,
        totalCents: 45000,
        fullTank: true,
        odometerKm: 1500,
        externalId: "nf-001",
      }),
    );
    const againData = await again.json();
    expect(againData.idempotent).toBe(true);
    expect(againData.abastecimento.id).toBe(firstData.abastecimento.id);

    const vehicles = await (await listVehicles(req("/api/v1/frota/veiculos", undefined, "GET"))).json();
    expect(vehicles.veiculos[0].odometerKm).toBe(1500);
    expect(org.id).toBeTruthy();
  });
});

describe("automações: A001 preview → aprovação → execução deduplicada; A002 tanque", () => {
  it("fluxo completo A001", async () => {
    const { user, org, vehicle } = await makeVehicle("auto@frota.com");
    const seq = [
      { odometerKm: 1000, liters: 40, fullTank: true },
      { odometerKm: 1200, liters: 20, fullTank: false },
      { odometerKm: 1500, liters: 30, fullTank: true },
      { odometerKm: 1800, liters: 30, fullTank: true },
      { odometerKm: 2100, liters: 30, fullTank: true },
      { odometerKm: 2400, liters: 42, fullTank: true },
    ];
    for (const e of seq) {
      await db.saveFuelEntry({
        orgId: org.id,
        userId: user.id,
        vehicleId: vehicle.id,
        fuelType: "gasolina",
        totalCents: 20000,
        occurredAt: new Date().toISOString(),
        source: "manual",
        ...e,
      });
    }
    await db.updateVeiculo(org.id, vehicle.id, { odometerKm: 2400 });

    const created = await createAutomation(req("/api/v1/frota/automacoes", { templateId: "A001", scopeVehicleId: vehicle.id }));
    const auto = (await created.json()).automacao;
    expect(created.status).toBe(201);

    const preview = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "preview" }))).json();
    expect(preview.preview.results[0].result).toBe("matched");
    expect(await db.listOccurrences(org.id)).toHaveLength(0);

    const runBeforeApproval = await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "run" }));
    expect(runBeforeApproval.status).toBe(409);

    const approval = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "request_approval" }))).json();
    const token = approval.approval.token as string;
    expect(token.startsWith("wat_")).toBe(true);

    const wrong = await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "activate", token: "wat_errado" }));
    expect(wrong.status).toBe(403);

    const activated = await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "activate", token }));
    expect(activated.status).toBe(200);

    const replay = await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "activate", token }));
    expect(replay.status).toBe(403);

    const run1 = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "run" }))).json();
    expect(run1.run.results[0].result).toBe("matched");
    expect(await db.listOccurrences(org.id)).toHaveLength(1);

    await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "run" }));
    expect(await db.listOccurrences(org.id)).toHaveLength(1);
  });

  it("A002: último abastecimento acima do tanque abre ocorrência", async () => {
    const { org, vehicle } = await makeVehicle("tanque@frota.com");
    await createFuel(
      req("/api/v1/frota/abastecimentos", {
        vehicleId: vehicle.id,
        liters: 72,
        totalCents: 45000,
        fullTank: true,
        odometerKm: 1100,
      }),
    );
    const auto = (await (await createAutomation(req("/api/v1/frota/automacoes", { templateId: "A002", scopeVehicleId: vehicle.id }))).json()).automacao;
    const approval = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "request_approval" }))).json();
    await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "activate", token: approval.approval.token }));
    await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "run" }));
    const occs = await db.listOccurrences(org.id);
    expect(occs).toHaveLength(1);
    expect(occs[0].category).toBe("Combustível");
  });
});

describe("operações: reservas, despesas, documentos, manutenção e ocorrências", () => {
  it("reserva encostada é permitida; sobreposta retorna 409", async () => {
    const { vehicle } = await makeVehicle("reservas@frota.com");
    const r1 = await createReservation(req("/api/v1/frota/reservas", {
      vehicleId: vehicle.id,
      startAt: "2026-12-20T10:00:00.000Z",
      endAt: "2026-12-20T11:00:00.000Z",
    }));
    expect(r1.status).toBe(201);
    const adjacent = await createReservation(req("/api/v1/frota/reservas", {
      vehicleId: vehicle.id,
      startAt: "2026-12-20T11:00:00.000Z",
      endAt: "2026-12-20T12:00:00.000Z",
    }));
    expect(adjacent.status).toBe(201);
    const overlap = await createReservation(req("/api/v1/frota/reservas", {
      vehicleId: vehicle.id,
      startAt: "2026-12-20T10:30:00.000Z",
      endAt: "2026-12-20T11:30:00.000Z",
    }));
    expect(overlap.status).toBe(409);
  });

  it("despesa com rateio em centavos soma o total", async () => {
    const { vehicle } = await makeVehicle("fin@frota.com");
    const res = await createExpense(req("/api/v1/frota/despesas", {
      category: "Manutenção",
      description: "Troca de óleo",
      amountCents: 10000,
      vehicleId: vehicle.id,
      competence: "2026-12",
      splitParts: 3,
    }));
    const data = await res.json();
    expect(res.status).toBe(201);
    expect(data.despesa.allocationsCents).toEqual([3334, 3333, 3333]);
  });

  it("documento vencendo entra nos alertas e no resumo da frota", async () => {
    const { vehicle } = await makeVehicle("docs@frota.com");
    const soon = new Date(Date.now() + 10 * 86_400_000);
    const validUntil = `${String(soon.getUTCDate()).padStart(2, "0")}/${String(soon.getUTCMonth() + 1).padStart(2, "0")}/${soon.getUTCFullYear()}`;
    const created = await createDocument(req("/api/v1/frota/documentos", {
      kind: "CRLV",
      title: "CRLV 2026",
      holderType: "vehicle",
      holderId: vehicle.id,
      validUntil,
    }));
    expect(created.status).toBe(201);

    const alerts = await (await expiryAlerts(req("/api/v1/alerts/vencimentos?dias=30", undefined, "GET"))).json();
    expect(alerts.items.some((i: { kind: string; documento: string }) => i.kind === "documento" && i.documento === "CRLV")).toBe(true);

    const report = await (await fleetReport(req("/api/v1/reports/fleet?dias=30", undefined, "GET"))).json();
    expect(report.summary.vehicles).toBeGreaterThan(0);
    expect(report.summary.expiringDocuments).toBeGreaterThan(0);
  });

  it("manutenção devida por km aparece; OS conclui", async () => {
    const { org, vehicle } = await makeVehicle("oficina@frota.com");
    await db.updateVeiculo(org.id, vehicle.id, { odometerKm: 51000 });
    const planRes = await createMaintenance(req("/api/v1/frota/manutencao", {
      kind: "plan",
      plan: { vehicleId: vehicle.id, name: "Revisão 5.000 km", intervalKm: 5000, lastServiceKm: 45000 },
    }));
    const plan = (await planRes.json()).plan;
    const view = await (await maintenance(req("/api/v1/frota/manutencao", undefined, "GET"))).json();
    expect(view.duePlanIds).toContain(plan.id);

    const woRes = await createMaintenance(req("/api/v1/frota/manutencao", {
      kind: "work_order",
      workOrder: { vehicleId: vehicle.id, planId: plan.id, title: "Revisão programada" },
    }));
    const wo = (await woRes.json()).workOrder;
    const done = await patchMaintenance(req("/api/v1/frota/manutencao", { id: wo.id, status: "completed" }, "PATCH"));
    const doneData = await done.json();
    expect(doneData.workOrder.closedAt).toBeTruthy();
  });

  it("ocorrência: resolver sem evidência é 422; com evidência resolve", async () => {
    const created = await createOccurrence(req("/api/v1/frota/ocorrencias", {
      title: "Pneu murcho",
      category: "Manutenção",
      severity: "high",
    }));
    const occ = (await created.json()).ocorrencia;
    await patchOccurrence(req("/api/v1/frota/ocorrencias", { id: occ.id, status: "in_progress" }, "PATCH"));
    const noEvidence = await patchOccurrence(req("/api/v1/frota/ocorrencias", { id: occ.id, status: "resolved" }, "PATCH"));
    expect(noEvidence.status).toBe(422);
    const resolved = await patchOccurrence(
      req("/api/v1/frota/ocorrencias", { id: occ.id, status: "resolved", evidence: "Foto do pneu calibrado" }, "PATCH"),
    );
    expect(resolved.status).toBe(200);
  });
});

describe("MCP de frota", () => {
  it("record_fuel_entry e fleet_summary via chave com escopos de frota", async () => {
    const { org, vehicle } = await makeVehicle("mcp@frota.com");
    const raw = `vfk_${crypto.randomBytes(16).toString("hex")}`;
    await db.createApiKey({
      orgId: org.id,
      name: "agente",
      keyHash: sha256(raw),
      prefix: raw.slice(0, 12),
      lastFour: raw.slice(-4),
      scopes: ["mcp:tools", "frota:write", "frota:read"],
      active: true,
    });
    const headers = { "x-api-key": raw };
    const call = await (await mcpPost(req("/api/v1/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "viofrota.record_fuel_entry",
        arguments: { vehicle_id: vehicle.id, liters: 40, total_cents: 24000, full_tank: true, odometer_km: 2000, external_id: "mcp-nf-1" },
      },
    }, "POST", headers))).json();
    expect(call.result.isError).toBe(false);
    expect(call.result.structuredContent.success).toBe(true);

    const summary = await (await mcpPost(req("/api/v1/mcp", {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "viofrota.fleet_summary", arguments: { dias: 30 } },
    }, "POST", headers))).json();
    expect(summary.result.structuredContent.summary.vehicles).toBeGreaterThan(0);
  });
});

describe("automações MVP restantes (executores tipados)", () => {
  async function activateAndRun(templateId: string, scopeVehicleId?: string) {
    const created = await createAutomation(req("/api/v1/frota/automacoes", { templateId, scopeVehicleId }));
    const auto = (await created.json()).automacao;
    expect(created.status).toBe(201);
    const approval = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "request_approval" }))).json();
    const activated = await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "activate", token: approval.approval.token }));
    expect(activated.status).toBe(200);
    const runBody = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "run" }))).json();
    return { auto, run: runBody.run };
  }

  const past = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  const future = (days: number) => {
    const d = new Date(Date.now() + days * 86_400_000);
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
  };

  it("A004 duplicado, A005 sem comprovante, A006 regressão e A007 intervalo <30min", async () => {
    const { user, org, vehicle } = await makeVehicle("regras1@frota.com");
    const base = { orgId: org.id, userId: user.id, vehicleId: vehicle.id, fuelType: "gasolina", source: "manual" as const };
    const when = past(2);
    await db.saveFuelEntry({ ...base, liters: 40, totalCents: 24000, fullTank: true, odometerKm: 1000, occurredAt: when, hasReceipt: false });
    await db.saveFuelEntry({ ...base, liters: 30, totalCents: 18000, fullTank: true, odometerKm: 1400, occurredAt: when, hasReceipt: false });
    await db.saveFuelEntry({ ...base, liters: 30, totalCents: 18000, fullTank: true, odometerKm: 1400, occurredAt: when, hasReceipt: true });
    await db.saveFuelEntry({ ...base, liters: 30, totalCents: 18000, fullTank: true, odometerKm: 1300, occurredAt: past(1), hasReceipt: true });

    const a004 = await activateAndRun("A004", vehicle.id);
    expect(a004.run.results[0].result).toBe("matched");
    const a005 = await activateAndRun("A005", vehicle.id);
    expect(a005.run.results[0].result).toBe("matched");
    const a006 = await activateAndRun("A006", vehicle.id);
    expect(a006.run.results[0].result).toBe("matched");

    const { user: user2, org: org2, vehicle: v2 } = await makeVehicle("regras2@frota.com");
    await db.saveFuelEntry({ orgId: org2.id, userId: user2.id, vehicleId: v2.id, fuelType: "gasolina", source: "manual", liters: 20, totalCents: 12000, fullTank: true, odometerKm: 100, occurredAt: past(1) });
    await db.saveFuelEntry({ orgId: org2.id, userId: user2.id, vehicleId: v2.id, fuelType: "gasolina", source: "manual", liters: 20, totalCents: 12000, fullTank: true, odometerKm: 300, occurredAt: new Date(new Date(past(1)).getTime() + 10 * 60_000).toISOString() });
    const a007 = await activateAndRun("A007", v2.id);
    expect(a007.run.results[0].result).toBe("matched");
  });

  it("A041/A043 CNH por motorista e A050 documento ausente", async () => {
    const { user, org, vehicle } = await makeVehicle("regras3@frota.com");
    await db.saveMotorista({
      orgId: org.id, userId: user.id, nome: "Vence Logo", cpf: "52998224725", dataNascimento: "15/03/1990",
      documento: "111", tipoDocumento: "cnh", validade: future(10), payloadHash: "h-a041",
    });
    await db.saveMotorista({
      orgId: org.id, userId: user.id, nome: "Já Venceu", cpf: "52998224725", dataNascimento: "15/03/1990",
      documento: "222", tipoDocumento: "cnh", validade: future(-3), payloadHash: "h-a043",
    });

    const a041 = await activateAndRun("A041");
    expect(a041.run.results.some((r: { result: string }) => r.result === "matched")).toBe(true);
    const a043 = await activateAndRun("A043");
    expect(a043.run.results.some((r: { result: string }) => r.result === "matched")).toBe(true);

    const a050 = await activateAndRun("A050", vehicle.id);
    expect(a050.run.results[0].result).toBe("matched");
    expect(a050.run.results[0].metrics.required_documents_missing).toBe(2);
  });

  it("A063 ocioso + A112 leitura desatualizada, A016 km restante, A019 vencida", async () => {
    const { user, org, vehicle } = await makeVehicle("regras4@frota.com");
    await db.saveFuelEntry({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, fuelType: "gasolina", liters: 40,
      totalCents: 24000, fullTank: true, odometerKm: 49600, occurredAt: past(10), source: "manual",
    });
    await db.updateVeiculo(org.id, vehicle.id, { odometerKm: 49600 });
    await db.saveMaintenancePlan({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, name: "Óleo",
      intervalKm: 5000, lastServiceKm: 45000,
    });

    const a063 = await activateAndRun("A063", vehicle.id);
    expect(a063.run.results[0].result).toBe("matched");
    const a112 = await activateAndRun("A112", vehicle.id);
    expect(a112.run.results[0].result).toBe("matched");
    const a016 = await activateAndRun("A016", vehicle.id);
    expect(a016.run.results[0].result).toBe("matched");
    expect(a016.run.results[0].metrics.km_remaining_to_service).toBe(400);

    await db.updateVeiculo(org.id, vehicle.id, { odometerKm: 51000 });
    const a019 = await activateAndRun("A019", vehicle.id);
    expect(a019.run.results[0].result).toBe("matched");
  });

  it("financeiro: A081 custo/km, A082 orçamento, A085 sem centro, A086 alçada; A117 resumo org", async () => {
    const { user, org, vehicle } = await makeVehicle("regras5@frota.com");
    await db.saveFuelEntry({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, fuelType: "gasolina", liters: 100,
      totalCents: 60000, fullTank: true, odometerKm: 1000, occurredAt: past(1), source: "manual",
    });
    await db.saveFuelEntry({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, fuelType: "gasolina", liters: 100,
      totalCents: 60000, fullTank: true, odometerKm: 2000, occurredAt: past(0), source: "manual",
    });
    await db.saveExpense({
      orgId: org.id, userId: user.id, category: "Manutenção", description: "Revisão cara",
      amountCents: 600000, vehicleId: vehicle.id, competence: new Date().toISOString().slice(0, 7),
      status: "submitted", hasReceipt: true,
    });

    const a081 = await activateAndRun("A081", vehicle.id);
    expect(a081.run.results[0].result).toBe("matched");
    const a082 = await activateAndRun("A082", vehicle.id);
    expect(a082.run.results[0].result).toBe("matched");
    const a085 = await activateAndRun("A085", vehicle.id);
    expect(a085.run.results[0].result).toBe("matched");
    const a086 = await activateAndRun("A086", vehicle.id);
    expect(a086.run.results[0].result).toBe("matched");

    const a117 = await activateAndRun("A117");
    expect(a117.run.results[0].result).toBe("matched");
    expect(a117.run.results[0].entityId).toBe("org");
  });
});
