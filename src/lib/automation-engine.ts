import crypto from "node:crypto";
import { db, type StoredAutomation, type StoredVeiculo } from "./db";
import { fuelCycle, type FuelEntryLike } from "./fleet-math";
import { parseDate } from "./rules";
import { sha256 } from "./security";
import type { ActorContext } from "./require-user";

/**
 * Motor de automações (D1/D3 do pacote SaaS_Gestao_Frotas): templates tipados,
 * preview dry-run, aprovação por token de uso único e execução com dedup de
 * ocorrências. Regras determinísticas — IA nunca participa do cálculo.
 */

export interface AutomationTemplate {
  templateId: string;
  name: string;
  category: string;
  description: string;
  severity: string;
  defaultConditions: Array<{ metric: string; operator: string; value: number }>;
}

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    templateId: "A001",
    name: "Consumo acima da referência",
    category: "Combustível",
    description: "L/100 km atual > baseline +20%, exigindo ≥3 ciclos e ≥300 km no ciclo atual.",
    severity: "medium",
    defaultConditions: [
      { metric: "fuel_l_per_100km_deviation_pct", operator: "gt", value: 20 },
      { metric: "valid_fuel_cycles", operator: "gte", value: 3 },
      { metric: "distance_km", operator: "gte", value: 300 },
    ],
  },
  {
    templateId: "A002",
    name: "Abastecimento superior ao tanque",
    category: "Combustível",
    description: "Último lançamento com litros acima da capacidade cadastrada do tanque.",
    severity: "medium",
    defaultConditions: [{ metric: "liters_latest", operator: "gt", value: -1 }],
  },
  {
    templateId: "A003",
    name: "Documento próximo do vencimento",
    category: "Documentação",
    description: "Documento da frota vencendo dentro de 30 dias.",
    severity: "high",
    defaultConditions: [{ metric: "days_until_document_expiry", operator: "lte", value: 30 }],
  },
];

export class AutomationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function conditionsOf(auto: StoredAutomation): Array<{ metric: string; operator: string; value: number }> {
  try {
    const parsed = JSON.parse(auto.conditionsJson) as { rules?: Array<{ metric: string; operator: string; value: number }> };
    return Array.isArray(parsed.rules) ? parsed.rules : [];
  } catch {
    return [];
  }
}

function compare(actual: number, operator: string, expected: number): boolean {
  switch (operator) {
    case "gt": return actual > expected;
    case "gte": return actual >= expected;
    case "lt": return actual < expected;
    case "lte": return actual <= expected;
    case "eq": return actual === expected;
    default: return false;
  }
}

/** Métricas por veículo para o template; null = dado insuficiente para aquela métrica. */
async function vehicleMetrics(
  orgId: string,
  vehicle: StoredVeiculo,
  templateId: string,
): Promise<Record<string, number | null>> {
  const metrics: Record<string, number | null> = {};
  const entries = (await db.listFuelEntries(orgId, vehicle.id))
    .slice()
    .sort((a, b) => a.odometerKm - b.odometerKm)
    .map<FuelEntryLike & { liters: number }>((f) => ({
      odometerKm: f.odometerKm,
      liters: f.liters,
      fullTank: f.fullTank,
    }));

  if (templateId === "A001") {
    // Segmenta ciclos cheio→cheio; atual = último ciclo, baseline = anteriores ponderados.
    const cycles: Array<{ distanceKm: number; liters: number; l100: number }> = [];
    let start = -1;
    for (let i = 0; i < entries.length; i++) {
      if (!entries[i].fullTank) continue;
      if (start >= 0) {
        const cycle = fuelCycle(entries.slice(start, i + 1));
        if (cycle) cycles.push({ distanceKm: cycle.distanceKm, liters: cycle.liters, l100: cycle.litersPer100Km });
      }
      start = i;
    }
    if (!cycles.length) {
      metrics.fuel_l_per_100km_deviation_pct = null;
      metrics.valid_fuel_cycles = cycles.length;
      metrics.distance_km = null;
    } else {
      const current = cycles[cycles.length - 1];
      const baselineCycles = cycles.slice(0, -1);
      const baselineLiters = baselineCycles.reduce((s, c) => s + c.liters, 0);
      const baselineDistance = baselineCycles.reduce((s, c) => s + c.distanceKm, 0);
      metrics.valid_fuel_cycles = cycles.length;
      metrics.distance_km = current.distanceKm;
      metrics.fuel_l_per_100km_deviation_pct =
        baselineDistance > 0 && baselineLiters > 0
          ? ((100 * current.liters) / current.distanceKm / ((100 * baselineLiters) / baselineDistance) - 1) * 100
          : null;
    }
  }

  if (templateId === "A002") {
    const latest = entries[entries.length - 1];
    metrics.liters_latest = latest ? latest.liters : null;
    metrics.tank_capacity_l = vehicle.tankCapacityL ?? null;
  }

  if (templateId === "A003") {
    const docs = (await db.listFleetDocuments(orgId)).filter(
      (d) => d.holderType === "vehicle" && d.holderId === vehicle.id,
    );
    let minDays: number | null = null;
    for (const d of docs) {
      const date = parseDate(d.validUntil);
      if (!date) continue;
      const days = Math.floor((date.getTime() - Date.now()) / 86_400_000);
      if (minDays === null || days < minDays) minDays = days;
    }
    metrics.days_until_document_expiry = minDays;
  }

  return metrics;
}

interface VehicleResult {
  vehicleId: string;
  result: "matched" | "not_matched" | "insufficient_data";
  metrics: Record<string, number | null>;
  occurrenceId?: string;
  deduplicated?: boolean;
}

export async function runAutomation(
  ctx: ActorContext,
  automation: StoredAutomation,
  opts: { dryRun?: boolean } = {},
): Promise<{ results: VehicleResult[]; dryRun: boolean }> {
  const dryRun = opts.dryRun === true;
  const conditions = conditionsOf(automation);
  const template = AUTOMATION_TEMPLATES.find((t) => t.templateId === automation.templateId);
  let vehicles: StoredVeiculo[];
  if (automation.scopeVehicleId) {
    const scoped = await db.getVeiculo(ctx.orgId, automation.scopeVehicleId);
    vehicles = scoped ? [scoped] : [];
  } else {
    vehicles = await db.listVeiculos(ctx.orgId);
  }

  const results: VehicleResult[] = [];

  for (const vehicle of vehicles) {
    const metrics = await vehicleMetrics(ctx.orgId, vehicle, automation.templateId);

    // A002: limiar é a capacidade do tanque do veículo, não um valor fixo.
    let matched = true;
    let insufficient = false;
    for (const cond of conditions) {
      const actual = metrics[cond.metric];
      if (actual === null || actual === undefined) {
        insufficient = true;
        continue;
      }
      const expected = automation.templateId === "A002" && cond.metric === "liters_latest"
        ? (vehicle.tankCapacityL ?? -1)
        : cond.value;
      if (!compare(actual, cond.operator, expected)) matched = false;
    }
    if (automation.templateId === "A002" && (vehicle.tankCapacityL === null || vehicle.tankCapacityL === undefined)) {
      insufficient = true;
    }

    const result: VehicleResult = {
      vehicleId: vehicle.id,
      result: insufficient ? "insufficient_data" : matched ? "matched" : "not_matched",
      metrics,
    };

    if (result.result === "matched" && !dryRun) {
      const dedupKey = `${automation.id}:${vehicle.id}:${automation.templateId}`;
      const existing = (await db.listOccurrences(ctx.orgId)).find(
        (o) => o.dedupKey === dedupKey && o.status !== "resolved" && o.status !== "discarded",
      );
      if (existing) {
        result.deduplicated = true;
        result.occurrenceId = existing.id;
      } else {
        const dueAt = new Date(
          Date.now() + (automation.escalationHours ?? 48) * 3_600_000,
        ).toISOString();
        const occ = await db.saveOccurrence({
          orgId: ctx.orgId,
          userId: ctx.id,
          title: `${automation.name} — ${vehicle.placa}`,
          description: `Automação ${automation.templateId} detectou: ${JSON.stringify(metrics)}`,
          category: template?.category ?? "Automação",
          severity: template?.severity ?? "medium",
          status: "open",
          vehicleId: vehicle.id,
          dueAt,
          dedupKey,
        });
        result.occurrenceId = occ.id;
      }
    }

    results.push(result);
    await db.saveAutomationRun({
      orgId: ctx.orgId,
      automationId: automation.id,
      vehicleId: vehicle.id,
      result: result.result,
      dryRun,
      evidence: JSON.stringify({ metrics, occurrenceId: result.occurrenceId ?? null, deduplicated: !!result.deduplicated }),
    });
  }

  return { results, dryRun };
}

function paramsHash(auto: StoredAutomation): string {
  return sha256(JSON.stringify([auto.templateId, auto.conditionsJson, auto.scopeType, auto.scopeVehicleId ?? "", auto.version]));
}

export async function requestApproval(
  ctx: ActorContext,
  automation: StoredAutomation,
): Promise<{ token: string; expiresAt: string }> {
  const token = `wat_${crypto.randomBytes(24).toString("hex")}`;
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  await db.updateAutomation(ctx.orgId, automation.id, {
    status: "pending_approval",
    approvalTokenHash: sha256(token),
    approvalExpiresAt: expiresAt,
    approvalParamsHash: paramsHash(automation),
  });
  return { token, expiresAt };
}

export async function activateWithApproval(
  ctx: ActorContext,
  automation: StoredAutomation,
  token: string,
): Promise<StoredAutomation> {
  const fail = (msg: string) => {
    throw new AutomationError("APPROVAL_INVALID", msg);
  };
  if (!automation.approvalTokenHash || !crypto.timingSafeEqual(Buffer.from(automation.approvalTokenHash), Buffer.from(sha256(token)))) {
    fail("Token de aprovação inválido");
  }
  if (!automation.approvalExpiresAt || new Date(automation.approvalExpiresAt).getTime() < Date.now()) {
    fail("Token de aprovação expirado");
  }
  if (automation.approvalParamsHash !== paramsHash(automation)) {
    fail("Parâmetros alterados desde a aprovação");
  }
  const updated = await db.updateAutomation(ctx.orgId, automation.id, {
    status: "active",
    approvalTokenHash: undefined,
    approvalExpiresAt: undefined,
    approvalParamsHash: undefined,
  });
  if (!updated) throw new AutomationError("NOT_FOUND", "Automação não encontrada");
  return updated;
}
