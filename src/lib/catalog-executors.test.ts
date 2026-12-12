import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "./db";
import { AUTOMATION_TEMPLATES, runAutomation } from "./automation-engine";
import type { ActorContext } from "./require-user";

let dataDir: string;
let orgId: string;
let userId: string;
let vehicleId: string;
let ctx: ActorContext;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-cat-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";

  const user = await db.createUser("catalogo@exemplo.com");
  userId = user.id;
  const org = await db.getOrCreatePersonalOrg(user);
  orgId = org.id;
  ctx = { id: user.id, email: user.email, orgId: org.id, role: "admin", via: "session", scopes: ["*"] };
  const vehicle = await db.saveVeiculo({
    orgId: org.id,
    userId: user.id,
    placa: "CAT1D23",
    renavam: "REN-CAT",
    marcaModelo: "VW / VAN",
    proprietario: "Empresa Catálogo",
    placaConfere: true,
    payloadHash: "manual",
    status: "available",
    tankCapacityL: 55,
    odometerKm: 50000,
    fuelType: "diesel",
    engineHours: 4900,
    requiredCategory: "D",
    baseLat: -23.55,
    baseLng: -46.63,
  });
  vehicleId = vehicle.id;
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function runTemplate(templateId: string, dryRun = true) {
  const template = AUTOMATION_TEMPLATES.find((t) => t.templateId === templateId)!;
  const auto = await db.saveAutomation({
    orgId,
    userId,
    templateId,
    name: template.name,
    status: "active",
    version: 1,
    scopeType: "all_active_vehicles",
    conditionsJson: JSON.stringify({ operator: "AND", rules: template.defaultConditions }),
    actionsJson: "[]",
    cooldownHours: 24,
  });
  return runAutomation(ctx, auto, { dryRun });
}

describe("catálogo de automações", () => {
  it("todos os executores implementados rodam sem erro (dry-run varredura)", async () => {
    // 119 execuções com persistência: estoura o timeout padrão de 5s em runners lentos.
    expect(AUTOMATION_TEMPLATES.length).toBeGreaterThanOrEqual(119);
    for (const template of AUTOMATION_TEMPLATES) {
      const auto = await db.saveAutomation({
        orgId,
        userId,
        templateId: template.templateId,
        name: template.name,
        status: "active",
        version: 1,
        scopeType: "all_active_vehicles",
        conditionsJson: JSON.stringify({ operator: "AND", rules: template.defaultConditions }),
        actionsJson: "[]",
        cooldownHours: 24,
      });
      const { results } = await runAutomation(ctx, auto, { dryRun: true });
      expect(results.length, template.templateId).toBeGreaterThanOrEqual(0);
    }
  }, 60_000);

  it("A003 preço acima da referência configurada", async () => {
    await db.saveFuelEntry({
      orgId, userId, vehicleId, fuelType: "diesel", liters: 40, totalCents: 40000,
      fullTank: true, odometerKm: 50100, occurredAt: new Date().toISOString(), source: "manual",
    });
    const { results } = await runTemplate("A003");
    expect(results[0].result).toBe("matched");
    expect(results[0].metrics.fuel_price_latest_cents_per_liter).toBe(1000);
  });

  it("A020 horímetro próximo do limite do plano", async () => {
    await db.updateVeiculo(orgId, vehicleId, { engineHours: 4990 });
    await db.saveMaintenancePlan({
      orgId, userId, vehicleId, name: "Motor", intervalHours: 500, lastServiceHours: 4500,
    });
    const { results } = await runTemplate("A020");
    expect(results[0].result).toBe("matched");
    expect(results[0].metrics.hours_remaining_to_service).toBe(10);
  });

  it("A025 reparo repetido do mesmo componente em 90 dias", async () => {
    const base = { orgId, userId, vehicleId, kind: "corrective", component: "embreagem", hasReceipt: true };
    await db.saveWorkOrder({ ...base, title: "Troca embreagem 1", status: "completed", closedAt: "2026-09-01T10:00:00.000Z", openedAt: "2026-08-30T10:00:00.000Z" });
    await db.saveWorkOrder({ ...base, title: "Troca embreagem 2", status: "completed", closedAt: "2026-09-20T10:00:00.000Z", openedAt: "2026-09-19T10:00:00.000Z" });
    const { results } = await runTemplate("A025");
    expect(results[0].result).toBe("matched");
    expect(results[0].metrics.warranty_repeat_count).toBe(1);
  });

  it("A107 distância da base via telemetria", async () => {
    await db.saveTelemetryEvent({
      orgId, userId, vehicleId, deviceId: "DEV-CAT", occurredAt: new Date().toISOString(), receivedAt: new Date().toISOString(),
      lat: -22.55, lng: -46.63, speedKmh: 80, ignition: true,
    });
    const { results } = await runTemplate("A107");
    expect(results[0].result).toBe("matched");
    expect(results[0].metrics.distance_to_base_km).toBeGreaterThan(50);
  });
});
