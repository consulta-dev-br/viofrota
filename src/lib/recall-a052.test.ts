import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "./db";
import { checkRecall } from "./recall-client";
import { runAutomation } from "./automation-engine";
import type { ActorContext } from "./require-user";

let dataDir: string;
let orgId: string;
let userId: string;
let vehicleId: string;
let ctx: ActorContext;

const CONFIRMED = {
  success: true,
  data: {
    status: "confirmed",
    confidence: "high",
    matches: [
      {
        level: 1,
        confidence: "high",
        reason: "Chassi dentro do padrão declarado na campanha",
        campaign: { id: "procon-1543-1", brand: "TOYOTA", model: "PICAPE HILUX", manufacturerNotice: "AP 24/01/2019", sourceUrl: "https://sistemas.procon.sp.gov.br/recall" },
      },
      {
        level: 3,
        confidence: "low",
        reason: "Apenas o modelo coincide",
        campaign: { id: "procon-2089-1", brand: "TOYOTA", model: "PICAPE HILUX", sourceUrl: "https://sistemas.procon.sp.gov.br/recall" },
      },
    ],
    coverage: { source: "Procon-SP", baseVersion: "2026-12-12", totalCampaignsInSource: 2317, vehicleCampaigns: 1499 },
    disclaimer: "Consulta indicativa sobre a base Procon-SP.",
  },
};

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-recall-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";
  process.env.RECALL_API_URL = "https://recall.consulta.dev.br";
  process.env.RECALL_API_KEY = "vfk_teste123";

  const user = await db.createUser("recall@exemplo.com");
  userId = user.id;
  const org = await db.getOrCreatePersonalOrg(user);
  orgId = org.id;
  ctx = { id: user.id, email: user.email, orgId: org.id, role: "admin", via: "session", scopes: ["*"] };
  const vehicle = await db.saveVeiculo({
    orgId: org.id,
    userId: user.id,
    placa: "HLX1D23",
    renavam: "REN-HLX",
    chassi: "8AJDY22G0F7008000",
    marcaModelo: "TOYOTA / HILUX",
    anoFabricacao: "2015",
    proprietario: "Empresa Recall",
    placaConfere: true,
    payloadHash: "manual",
  });
  vehicleId = vehicle.id;
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("recall-client", () => {
  it("monta o corpo {vin,brand,model,modelYear} e manda a chave", async () => {
    let seenBody: Record<string, unknown> = {};
    let seenKey = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        seenBody = JSON.parse(String(init?.body ?? "{}"));
        seenKey = new Headers(init?.headers as Record<string, string>).get("x-api-key") ?? "";
        return new Response(JSON.stringify(CONFIRMED), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const result = await checkRecall({ chassi: "8AJDY22G0F7008000", marcaModelo: "TOYOTA / HILUX", anoFabricacao: "2015" });
    expect(seenBody).toEqual({ vin: "8AJDY22G0F7008000", brand: "TOYOTA", model: "HILUX", modelYear: 2015 });
    expect(seenKey).toBe("vfk_teste123");
    expect(result.status).toBe("confirmed");
    expect(result.matches).toHaveLength(2);
  });
});

describe("A052 no motor", () => {
  it("match confirmado abre ocorrência (dedup) e grava o selo no veículo", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(CONFIRMED), { status: 200, headers: { "Content-Type": "application/json" } })),
    );
    const auto = await db.saveAutomation({
      orgId,
      userId,
      templateId: "A052",
      name: "Recall identificado",
      status: "active",
      version: 1,
      scopeType: "vehicle",
      scopeVehicleId: vehicleId,
      conditionsJson: JSON.stringify({ operator: "AND", rules: [{ metric: "recall_confirmed_matches", operator: "gte", value: 1 }] }),
      actionsJson: "[]",
      cooldownHours: 24,
    });

    const run1 = await runAutomation(ctx, auto, { dryRun: false });
    expect(run1.results[0].result).toBe("matched");
    expect(run1.results[0].metrics.recall_confirmed_matches).toBe(1);
    expect(run1.results[0].metrics.recall_possible_matches).toBe(1);

    const occs = await db.listOccurrences(orgId);
    expect(occs).toHaveLength(1);
    expect(occs[0].category).toBe("Documentação");

    const vehicle = await db.getVeiculo(orgId, vehicleId);
    expect(vehicle?.recallStatus).toBe("confirmed");
    expect(vehicle?.recallMatches).toBe(2);

    await runAutomation(ctx, auto, { dryRun: false });
    expect(await db.listOccurrences(orgId)).toHaveLength(1);
  });

  it("API fora do ar vira insufficient_data — nunca 'sem recall'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const vehicle2 = await db.saveVeiculo({
      orgId, userId, placa: "HLX2D23", renavam: "REN-HLX2", chassi: "8AJDY22G0F7009699",
      marcaModelo: "TOYOTA / HILUX", anoFabricacao: "2015", proprietario: "Empresa Recall",
      placaConfere: true, payloadHash: "manual",
    });
    const auto = await db.saveAutomation({
      orgId,
      userId,
      templateId: "A052",
      name: "Recall identificado (falha)",
      status: "active",
      version: 1,
      scopeType: "vehicle",
      scopeVehicleId: vehicle2.id,
      conditionsJson: JSON.stringify({ operator: "AND", rules: [{ metric: "recall_confirmed_matches", operator: "gte", value: 1 }] }),
      actionsJson: "[]",
      cooldownHours: 24,
    });
    const { results } = await runAutomation(ctx, auto, { dryRun: true });
    expect(results[0].result).toBe("insufficient_data");
    expect(results[0].metrics.recall_confirmed_matches).toBeNull();
  });
});
