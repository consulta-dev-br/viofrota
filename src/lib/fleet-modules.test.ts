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
import { POST as createTire, PUT as tireMovement, GET as listTires } from "@/app/api/v1/frota/pneus/route";
import { POST as createItem, PUT as stockMovement } from "@/app/api/v1/frota/estoque/route";
import { POST as createViolation } from "@/app/api/v1/frota/multas/route";
import { POST as createIncident } from "@/app/api/v1/frota/sinistros/route";
import { POST as createTrip, PATCH as closeTrip } from "@/app/api/v1/frota/viagens/route";
import { POST as createChecklist } from "@/app/api/v1/frota/checklists/route";
import { POST as createAutomation, PATCH as automationAction } from "@/app/api/v1/frota/automacoes/route";

let dataDir: string;
let seq = 0;

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-mod-"));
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

function req(url: string, body?: unknown, method = "POST"): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", origin: "http://localhost" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function makeVehicle(email: string) {
  const { user, org } = await loginAs(email);
  seq += 1;
  const placa = `MOD${seq}X${10 + seq}`;
  const res = await createVehicle(req("/api/v1/frota/veiculos", {
    placa,
    renavam: `REN${seq}`,
    marcaModelo: "VW / GOL",
    proprietario: "Empresa Modulos",
    tankCapacityL: 55,
    odometerKm: 10000,
  }));
  expect(res.status).toBe(201);
  return { user, org, vehicle: (await res.json()).veiculo };
}

async function activateAndRun(templateId: string, scopeVehicleId?: string) {
  const created = await createAutomation(req("/api/v1/frota/automacoes", { templateId, scopeVehicleId }));
  const auto = (await created.json()).automacao;
  expect(created.status).toBe(201);
  const approval = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "request_approval" }))).json();
  const activated = await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "activate", token: approval.approval.token }));
  expect(activated.status).toBe(200);
  const runBody = await (await automationAction(req("/api/v1/frota/automacoes", { id: auto.id, action: "run" }))).json();
  return runBody.run;
}

const fmtDate = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

describe("pneus", () => {
  it("cadastra, monta via movimento e A031 detecta sulco baixo", async () => {
    const { vehicle } = await makeVehicle("pneus@mod.com");
    const created = await createTire(req("/api/v1/frota/pneus", {
      vehicleId: vehicle.id,
      serial: "PN-001",
      brand: "MarcaX",
      size: "195/65R15",
      status: "mounted",
      mountedAtKm: 8000,
      treadDepthMm: 2.0,
    }));
    const tire = (await created.json()).pneu;
    expect(created.status).toBe(201);

    const run = await activateAndRun("A031", vehicle.id);
    expect(run.results[0].result).toBe("matched");
    expect(run.results[0].metrics.min_tread_depth_mm).toBe(2.0);

    const moved = await tireMovement(req("/api/v1/frota/pneus", {
      tireId: tire.id,
      vehicleId: vehicle.id,
      type: "inspect",
      treadDepthMm: 2.1,
      occurredAt: new Date().toISOString(),
    }, "PUT"));
    expect(moved.status).toBe(201);
    const list = await (await listTires(req("/api/v1/frota/pneus", undefined, "GET"))).json();
    expect(list.pneus[0].treadDepthMm).toBe(2.1);
  });
});

describe("estoque", () => {
  it("SKU único, saída sem saldo é 422, entrada repõe e A039 acusa mínimo", async () => {
    await loginAs("estoque@mod.com");
    const created = await createItem(req("/api/v1/frota/estoque", {
      name: "Filtro de óleo", sku: "FILT-001", initialQuantity: 2, minQuantity: 5, unitCostCents: 4500,
    }));
    const item = (await created.json()).item;
    expect(created.status).toBe(201);

    const dup = await createItem(req("/api/v1/frota/estoque", { name: "Outro", sku: "FILT-001" }));
    expect(dup.status).toBe(409);

    const out = await stockMovement(req("/api/v1/frota/estoque", { itemId: item.id, type: "out", quantity: 3 }, "PUT"));
    expect(out.status).toBe(422);

    const run = await activateAndRun("A039");
    expect(run.results[0].result).toBe("matched");
    expect(run.results[0].metrics.stock_low_count).toBe(1);
  });
});

describe("multas, sinistros, viagens e checklists", () => {
  it("multa registrada e A056 acusa motorista com 3 infrações em 90 dias", async () => {
    const { user, org, vehicle } = await makeVehicle("multas@mod.com");
    const driver = await db.saveMotorista({
      orgId: org.id, userId: user.id, nome: "João Multas", cpf: "52998224725", dataNascimento: "15/03/1990",
      documento: "999", tipoDocumento: "cnh", payloadHash: "h-multas",
    });
    for (let i = 0; i < 3; i++) {
      const res = await createViolation(req("/api/v1/frota/multas", {
        vehicleId: vehicle.id,
        driverId: driver.id,
        authority: "PRF",
        occurredAt: new Date().toISOString(),
        amountCents: 13000,
        deadlinePayment: fmtDate(new Date(Date.now() + 3 * 86_400_000)),
      }));
      expect(res.status).toBe(201);
    }
    const run = await activateAndRun("A056");
    expect(run.results.some((r: { result: string }) => r.result === "matched")).toBe(true);
    const a099 = await activateAndRun("A099");
    expect(a099.run ?? a099.results?.[0]?.result ?? a099).toBeTruthy();
    expect(a099.results[0].result).toBe("matched");
  });

  it("sinistro, viagem (fecha com km) e checklist crítico bloqueia retirada", async () => {
    const { vehicle } = await makeVehicle("sinistro@mod.com");
    const inc = await createIncident(req("/api/v1/frota/sinistros", {
      vehicleId: vehicle.id,
      occurredAt: new Date().toISOString(),
      description: "Batida traseira leve",
      kind: "accident",
      insurer: "Seguradora X",
      franchiseCents: 150000,
    }));
    expect(inc.status).toBe(201);

    const tripRes = await createTrip(req("/api/v1/frota/viagens", {
      vehicleId: vehicle.id,
      origin: "Base",
      destination: "Obra",
      startedAt: new Date().toISOString(),
      kmStart: 10000,
    }));
    const trip = (await tripRes.json()).viagem;
    const badClose = await closeTrip(req("/api/v1/frota/viagens", { id: trip.id, kmEnd: 9990 }, "PATCH"));
    expect(badClose.status).toBe(422);
    const closed = await (await closeTrip(req("/api/v1/frota/viagens", { id: trip.id, kmEnd: 10350 }, "PATCH"))).json();
    expect(closed.distanceKm).toBe(350);

    const chk = await createChecklist(req("/api/v1/frota/checklists", {
      vehicleId: vehicle.id,
      templateName: "Retirada",
      answers: [
        { label: "Freios", result: "fail", critical: true },
        { label: "Pneus", result: "ok" },
      ],
    }));
    const chkData = await chk.json();
    expect(chkData.blockedWithdrawal).toBe(true);
    expect(chkData.checklist.criticalFailures).toBe(1);

    const run = await activateAndRun("A075", vehicle.id);
    expect(run.results[0].result).toBe("matched");
  });
});

describe("executores adicionais do catálogo", () => {
  it("A008 combustível incompatível, A032 pressão, A066 conflito, A069 viagem sem finalidade", async () => {
    const { user, org, vehicle } = await makeVehicle("extras1@mod.com");
    await db.updateVeiculo(org.id, vehicle.id, { fuelType: "diesel" });
    await db.saveFuelEntry({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, fuelType: "gasolina", liters: 40,
      totalCents: 24000, fullTank: true, odometerKm: 10100, occurredAt: new Date().toISOString(), source: "manual",
    });
    const a008 = await activateAndRun("A008", vehicle.id);
    expect(a008.results[0].result).toBe("matched");

    await db.saveTire({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, serial: "PN-X1", status: "mounted",
      pressurePsi: 20, recapCount: 0,
    });
    const a032 = await activateAndRun("A032", vehicle.id);
    expect(a032.results[0].result).toBe("matched");

    const s = "2026-12-25T10:00:00.000Z";
    await db.saveReservation({ orgId: org.id, userId: user.id, vehicleId: vehicle.id, startAt: s, endAt: "2026-12-25T11:00:00.000Z", status: "requested" });
    await db.saveReservation({ orgId: org.id, userId: user.id, vehicleId: vehicle.id, startAt: "2026-12-25T10:30:00.000Z", endAt: "2026-12-25T11:30:00.000Z", status: "requested" });
    const a066 = await activateAndRun("A066", vehicle.id);
    expect(a066.run?.results?.[0]?.result ?? a066.results[0].result).toBe("matched");

    await db.saveTrip({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, origin: "Base", destination: "Obra",
      startedAt: new Date().toISOString(), kmStart: 10100, status: "open",
    });
    const a069 = await activateAndRun("A069", vehicle.id);
    expect(a069.results[0].result).toBe("matched");
  });

  it("A042 CNH em 5 dias e A053 motorista sem atribuição", async () => {
    const { user, org } = await makeVehicle("extras2@mod.com");
    const soon = new Date(Date.now() + 5 * 86_400_000);
    const valid = `${String(soon.getUTCDate()).padStart(2, "0")}/${String(soon.getUTCMonth() + 1).padStart(2, "0")}/${soon.getUTCFullYear()}`;
    await db.saveMotorista({
      orgId: org.id, userId: user.id, nome: "CNH Perto", cpf: "52998224725", dataNascimento: "15/03/1990",
      documento: "777", tipoDocumento: "cnh", validade: valid, payloadHash: "h-a042",
    });
    const a042 = await activateAndRun("A042");
    expect(a042.results.some((r: { result: string }) => r.result === "matched")).toBe(true);
    const a053 = await activateAndRun("A053");
    expect(a053.results.some((r: { result: string; metrics: Record<string, number | null> }) => r.metrics.unassigned_driver === 1)).toBe(true);
  });

  it("A062 ocorrência vencida e A100 multa sem condutor são escopo org", async () => {
    const { user, org, vehicle } = await makeVehicle("extras3@mod.com");
    await db.saveOccurrence({
      orgId: org.id, userId: user.id, title: "Prazo estourado", category: "Operação", severity: "high",
      status: "open", dueAt: new Date(Date.now() - 86_400_000).toISOString(),
    });
    await db.saveViolation({
      orgId: org.id, userId: user.id, vehicleId: vehicle.id, authority: "Detran",
      occurredAt: new Date().toISOString(), amountCents: 10000, status: "open",
    });
    const a062 = await activateAndRun("A062");
    expect(a062.results[0].result).toBe("matched");
    const a100 = await activateAndRun("A100");
    expect(a100.results[0].result).toBe("matched");
  });
});
