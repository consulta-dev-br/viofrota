import crypto from "node:crypto";
import { db, type StoredAutomation, type StoredVeiculo } from "./db";
import { fuelCycle, type FuelEntryLike } from "./fleet-math";
import { maintenanceDue } from "./fleet-math";
import { parseDate } from "./rules";
import { sha256 } from "./security";
import type { ActorContext } from "./require-user";

/**
 * Motor de automações (catálogo SaaS_Gestao_Frotas): executores tipados por
 * template, preview dry-run, aprovação por token de uso único e dedup.
 * Entidades: vehicle (por veículo), driver (por motorista), org (uma vez).
 * Os demais templates do catálogo (120) ficam importados em docs/frotas —
 * cada um exige executor tipado + fixture antes de ativar (ver STATUS.md).
 */

export interface AutomationTemplate {
  templateId: string;
  name: string;
  category: string;
  description: string;
  severity: string;
  entity: "vehicle" | "driver" | "org";
  defaultConditions: Array<{ metric: string; operator: string; value: number }>;
}

const C = (metric: string, operator: string, value: number) => ({ metric, operator, value });

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  { templateId: "A001", name: "Consumo acima da referência", category: "Combustível", description: "L/100 km atual > baseline +20%, ≥3 ciclos e ≥300 km.", severity: "medium", entity: "vehicle", defaultConditions: [C("fuel_l_per_100km_deviation_pct", "gt", 20), C("valid_fuel_cycles", "gte", 3), C("distance_km", "gte", 300)] },
  { templateId: "A002", name: "Abastecimento superior ao tanque", category: "Combustível", description: "Último lançamento acima da capacidade do tanque.", severity: "medium", entity: "vehicle", defaultConditions: [C("liters_latest", "gt", -1)] },
  { templateId: "A004", name: "Abastecimento duplicado", category: "Combustível", description: "Mesma chave veículo/data/valor/litros (ou externalId repetido).", severity: "medium", entity: "vehicle", defaultConditions: [C("duplicate_fuel_count", "gte", 1)] },
  { templateId: "A005", name: "Abastecimento sem comprovante", category: "Combustível", description: "Lançamento sem comprovante há mais de 24h.", severity: "low", entity: "vehicle", defaultConditions: [C("fuel_without_receipt_24h", "gte", 1)] },
  { templateId: "A006", name: "Hodômetro inconsistente", category: "Combustível", description: "Leitura menor que a anterior sem troca registrada.", severity: "high", entity: "vehicle", defaultConditions: [C("odometer_regressions", "gte", 1)] },
  { templateId: "A007", name: "Intervalo incompatível entre abastecimentos", category: "Combustível", description: "Segundo abastecimento em menos de 30 min.", severity: "low", entity: "vehicle", defaultConditions: [C("min_fuel_interval_minutes", "lt", 30)] },
  { templateId: "A011", name: "Limite mensal de combustível", category: "Combustível", description: "Gasto mensal acima do limite configurado na condição (centavos).", severity: "medium", entity: "vehicle", defaultConditions: [C("monthly_fuel_cents", "gt", 100000)] },
  { templateId: "A012", name: "Eficiência abaixo da meta", category: "Combustível", description: "km/L abaixo da meta comparável (ciclos válidos).", severity: "medium", entity: "vehicle", defaultConditions: [C("km_per_liter_latest", "lt", 8)] },
  { templateId: "A016", name: "Troca de óleo próxima (km)", category: "Manutenção", description: "Km restantes para o plano ≤500 e >0.", severity: "medium", entity: "vehicle", defaultConditions: [C("km_remaining_to_service", "lte", 500), C("km_remaining_to_service", "gte", 0)] },
  { templateId: "A017", name: "Troca de óleo próxima (tempo)", category: "Manutenção", description: "Dias restantes para o plano ≤15 e ≥0.", severity: "medium", entity: "vehicle", defaultConditions: [C("days_remaining_to_service", "lte", 15), C("days_remaining_to_service", "gte", 0)] },
  { templateId: "A018", name: "Revisão próxima", category: "Manutenção", description: "Km restantes ≤500 OU dias restantes ≤15 conforme o plano.", severity: "medium", entity: "vehicle", defaultConditions: [C("km_remaining_to_service", "lte", 500)] },
  { templateId: "A019", name: "Preventiva vencida", category: "Manutenção", description: "Limite de km ou de data do plano atingido sem conclusão.", severity: "high", entity: "vehicle", defaultConditions: [C("maintenance_overdue_count", "gte", 1)] },
  { templateId: "A023", name: "OS atrasada", category: "Manutenção", description: "Ordem de serviço aberta com prazo vencido.", severity: "high", entity: "vehicle", defaultConditions: [C("open_work_order_overdue_count", "gte", 1)] },
  { templateId: "A041", name: "CNH vence em 60 dias", category: "Documentação", description: "0 ≤ dias até o vencimento da CNH ≤60.", severity: "high", entity: "driver", defaultConditions: [C("days_until_cnh_expiry", "lte", 60), C("days_until_cnh_expiry", "gte", 0)] },
  { templateId: "A043", name: "CNH vencida", category: "Documentação", description: "Validade da CNH expirada.", severity: "critical", entity: "driver", defaultConditions: [C("days_until_cnh_expiry", "lt", 0)] },
  { templateId: "A045", name: "Licenciamento próximo", category: "Documentação", description: "CRLV vencendo em até 30 dias.", severity: "high", entity: "vehicle", defaultConditions: [C("days_until_crlv_expiry", "lte", 30), C("days_until_crlv_expiry", "gte", 0)] },
  { templateId: "A047", name: "Seguro próximo do vencimento", category: "Documentação", description: "Seguro vencendo em até 30 dias.", severity: "high", entity: "vehicle", defaultConditions: [C("days_until_insurance_expiry", "lte", 30), C("days_until_insurance_expiry", "gte", 0)] },
  { templateId: "A050", name: "Documento obrigatório ausente", category: "Documentação", description: "Veículo sem CRLV e/ou Seguro cadastrados.", severity: "high", entity: "vehicle", defaultConditions: [C("required_documents_missing", "gte", 1)] },
  { templateId: "A054", name: "Veículo sem condutor", category: "Motoristas", description: "Operação aberta sem atribuição válida de motorista.", severity: "medium", entity: "vehicle", defaultConditions: [C("unassigned_vehicle", "eq", 1)] },
  { templateId: "A063", name: "Veículo ocioso", category: "Utilização", description: "Sem utilização registrada há ≥7 dias (último abastecimento).", severity: "low", entity: "vehicle", defaultConditions: [C("days_since_last_use", "gte", 7)] },
  { templateId: "A081", name: "Custo/km acima da meta", category: "Financeiro", description: "Custo/km (despesas do veículo) acima da meta na condição, com ≥300 km.", severity: "medium", entity: "vehicle", defaultConditions: [C("cost_per_km_cents", "gt", 200), C("distance_km_total", "gte", 300)] },
  { templateId: "A082", name: "Orçamento mensal excedido", category: "Financeiro", description: "Despesas do mês acima do orçamento configurado na condição (centavos).", severity: "high", entity: "vehicle", defaultConditions: [C("monthly_expense_cents", "gt", 500000)] },
  { templateId: "A083", name: "Despesa duplicada", category: "Financeiro", description: "Mesma chave de dedup (fornecedor+valor+descrição) repetida.", severity: "medium", entity: "vehicle", defaultConditions: [C("duplicate_expense_count", "gte", 1)] },
  { templateId: "A084", name: "Despesa sem comprovante", category: "Financeiro", description: "Despesa sem comprovante há mais de 24h.", severity: "low", entity: "vehicle", defaultConditions: [C("expense_without_receipt_24h", "gte", 1)] },
  { templateId: "A085", name: "Despesa sem centro de custo", category: "Financeiro", description: "Centro de custo obrigatório ausente.", severity: "low", entity: "vehicle", defaultConditions: [C("expense_without_cost_center", "gte", 1)] },
  { templateId: "A086", name: "Despesa acima da alçada", category: "Financeiro", description: "Maior despesa acima do limite configurado na condição (centavos).", severity: "high", entity: "vehicle", defaultConditions: [C("max_expense_cents", "gt", 100000)] },
  { templateId: "A093", name: "Aumento do custo operacional", category: "Financeiro", description: "Custo operacional do mês > baseline (mês anterior) +15%.", severity: "medium", entity: "org", defaultConditions: [C("operational_cost_variation_pct", "gt", 15)] },
  { templateId: "A112", name: "Hodômetro desatualizado", category: "Qualidade", description: "Última leitura válida há mais de 7 dias em ativo em uso.", severity: "low", entity: "vehicle", defaultConditions: [C("days_since_last_reading", "gt", 7)] },
  { templateId: "A117", name: "Resumo diário", category: "Inteligência gerencial", description: "Slot diário com dados consolidados disponíveis.", severity: "low", entity: "org", defaultConditions: [C("vehicles_count", "gte", 1)] },
  { templateId: "A118", name: "Análise semanal", category: "Inteligência gerencial", description: "Slot semanal com janela completa (tem veículos cadastrados).", severity: "low", entity: "org", defaultConditions: [C("vehicles_count", "gte", 1)] },
  { templateId: "A119", name: "Fechamento mensal", category: "Inteligência gerencial", description: "Primeiro dia do mês com período anterior disponível.", severity: "medium", entity: "org", defaultConditions: [C("vehicles_count", "gte", 1)] },
  { templateId: "A031", name: "Sulco do pneu baixo", category: "Pneus", description: "Menor sulco entre pneus montados ≤ limite da condição (mm).", severity: "high", entity: "vehicle", defaultConditions: [C("min_tread_depth_mm", "lte", 2.5)] },
  { templateId: "A033", name: "Rodízio próximo", category: "Pneus", description: "≥4.500 km desde a montagem (intervalo 5.000 km).", severity: "low", entity: "vehicle", defaultConditions: [C("km_since_tire_mount", "gte", 4500)] },
  { templateId: "A036", name: "Inspeção de pneu vencida", category: "Pneus", description: "Última inspeção há mais de 30 dias.", severity: "medium", entity: "vehicle", defaultConditions: [C("days_since_tire_inspection", "gt", 30)] },
  { templateId: "A039", name: "Estoque abaixo do mínimo", category: "Pneus", description: "Itens de estoque abaixo do mínimo configurado.", severity: "medium", entity: "org", defaultConditions: [C("stock_low_count", "gte", 1)] },
  { templateId: "A040", name: "Remoção de pneu sem motivo", category: "Pneus", description: "Movimento de remoção sem motivo registrado.", severity: "low", entity: "vehicle", defaultConditions: [C("tire_removal_without_reason", "gte", 1)] },
  { templateId: "A056", name: "Infrações recorrentes do motorista", category: "Motoristas", description: "≥3 infrações confirmadas em 90 dias.", severity: "high", entity: "driver", defaultConditions: [C("infractions_90d", "gte", 3)] },
  { templateId: "A065", name: "Retirada próxima", category: "Utilização", description: "Reserva aprovada/solicitada começando em ≤60 min.", severity: "low", entity: "vehicle", defaultConditions: [C("minutes_until_next_reservation", "lte", 60), C("minutes_until_next_reservation", "gte", 0)] },
  { templateId: "A067", name: "Devolução atrasada", category: "Utilização", description: "Reserva aprovada com fim previsto no passado.", severity: "medium", entity: "vehicle", defaultConditions: [C("overdue_reservations", "gte", 1)] },
  { templateId: "A075", name: "Item crítico falhou no checklist", category: "Checklist", description: "Último checklist do veículo com falha crítica.", severity: "critical", entity: "vehicle", defaultConditions: [C("latest_checklist_critical_failures", "gte", 1)] },
  { templateId: "A097", name: "Indicação de condutor próxima", category: "Multas e sinistros", description: "Prazo de indicação vencendo em ≤7 dias.", severity: "high", entity: "org", defaultConditions: [C("violations_indication_due_7d", "gte", 1)] },
  { templateId: "A098", name: "Recurso de multa próximo", category: "Multas e sinistros", description: "Prazo de recurso vencendo em ≤7 dias e em análise.", severity: "medium", entity: "org", defaultConditions: [C("violations_appeal_due_7d", "gte", 1)] },
  { templateId: "A099", name: "Pagamento de multa próximo", category: "Multas e sinistros", description: "Prazo de pagamento vencendo em ≤7 dias e não pago.", severity: "high", entity: "org", defaultConditions: [C("violations_payment_due_7d", "gte", 1)] },
  { templateId: "A104", name: "Rastreador sem comunicação", category: "Telemetria", description: "Último evento há mais de 30 min (janela esperada).", severity: "medium", entity: "vehicle", defaultConditions: [C("minutes_since_last_telemetry", "gt", 30)] },
  { templateId: "A105", name: "Velocidade acima do limite", category: "Telemetria", description: "Velocidade máxima em 7 dias acima do limite na condição (km/h).", severity: "high", entity: "vehicle", defaultConditions: [C("max_speed_7d", "gt", 110)] },
  { templateId: "A111", name: "Falha mecânica via telemetria", category: "Telemetria", description: "Código diagnóstico válido nos últimos 7 dias.", severity: "high", entity: "vehicle", defaultConditions: [C("diagnostic_events_7d", "gte", 1)] },
  { templateId: "A008", name: "Combustível incompatível", category: "Combustível", description: "Último abastecimento fora do tipo cadastrado para o veículo.", severity: "medium", entity: "vehicle", defaultConditions: [C("fuel_type_mismatch_latest", "eq", 1)] },
  { templateId: "A013", name: "Abastecimento em ativo indisponível", category: "Combustível", description: "Veículo em manutenção/bloqueado recebeu abastecimento recente.", severity: "high", entity: "vehicle", defaultConditions: [C("fuel_on_unavailable_latest", "eq", 1)] },
  { templateId: "A022", name: "OS sem movimentação", category: "Manutenção", description: "Ordem aberta há mais de 48h sem conclusão.", severity: "medium", entity: "vehicle", defaultConditions: [C("open_work_order_stale_count", "gte", 1)] },
  { templateId: "A027", name: "Parada prolongada", category: "Manutenção", description: "OS aberta há mais de 72h.", severity: "medium", entity: "vehicle", defaultConditions: [C("oldest_open_work_order_days", "gt", 3)] },
  { templateId: "A030", name: "Custo de manutenção elevado", category: "Manutenção", description: "Custo de manutenção por km acima da meta configurada (centavos).", severity: "medium", entity: "vehicle", defaultConditions: [C("maintenance_cost_per_km_cents", "gt", 100), C("distance_km_total", "gte", 300)] },
  { templateId: "A032", name: "Pressão de pneu fora da faixa", category: "Pneus", description: "Pressão abaixo de 28 ou acima de 44 psi (faixa padrão configurável na condição via métrica).", severity: "high", entity: "vehicle", defaultConditions: [C("tire_pressure_out_of_range", "gte", 1)] },
  { templateId: "A034", name: "Km do pneu incompatível", category: "Pneus", description: "Montagem registrada acima do hodômetro atual.", severity: "medium", entity: "vehicle", defaultConditions: [C("tire_km_inconsistent_count", "gte", 1)] },
  { templateId: "A038", name: "Recapagem próxima do limite", category: "Pneus", description: "Pneu com 2+ recapagens montado.", severity: "low", entity: "vehicle", defaultConditions: [C("tire_recap_limit_count", "gte", 1)] },
  { templateId: "A042", name: "CNH vence em 7 dias", category: "Documentação", description: "0 ≤ dias até o vencimento da CNH ≤7.", severity: "critical", entity: "driver", defaultConditions: [C("days_until_cnh_expiry", "lte", 7), C("days_until_cnh_expiry", "gte", 0)] },
  { templateId: "A046", name: "IPVA próximo", category: "Documentação", description: "IPVA vencendo em ≤7 dias.", severity: "high", entity: "vehicle", defaultConditions: [C("days_until_ipva_expiry", "lte", 7), C("days_until_ipva_expiry", "gte", 0)] },
  { templateId: "A048", name: "Locação próxima do término", category: "Documentação", description: "Contrato de locação vencendo em ≤60 dias.", severity: "medium", entity: "vehicle", defaultConditions: [C("days_until_lease_expiry", "lte", 60), C("days_until_lease_expiry", "gte", 0)] },
  { templateId: "A049", name: "Inspeção obrigatória vencida", category: "Documentação", description: "Inspeção cadastrada expirada.", severity: "high", entity: "vehicle", defaultConditions: [C("days_until_inspection_expiry", "lt", 0)] },
  { templateId: "A051", name: "Certificação próxima", category: "Documentação", description: "Certificação/treinamento do motorista vencendo em ≤30 dias.", severity: "medium", entity: "driver", defaultConditions: [C("days_until_cert_expiry", "lte", 30), C("days_until_cert_expiry", "gte", 0)] },
  { templateId: "A053", name: "Motorista sem atribuição", category: "Motoristas", description: "Condutor cadastrado sem veículo atribuído.", severity: "low", entity: "driver", defaultConditions: [C("unassigned_driver", "eq", 1)] },
  { templateId: "A059", name: "Termo não assinado", category: "Motoristas", description: "Termo obrigatório (documento) ausente para o motorista.", severity: "medium", entity: "driver", defaultConditions: [C("driver_term_missing", "eq", 1)] },
  { templateId: "A062", name: "Pendência não respondida", category: "Motoristas", description: "Ocorrências com prazo vencido e ainda abertas.", severity: "high", entity: "org", defaultConditions: [C("overdue_occurrences", "gte", 1)] },
  { templateId: "A066", name: "Conflito de reserva", category: "Utilização", description: "Reservas sobrepostas para o mesmo veículo.", severity: "medium", entity: "vehicle", defaultConditions: [C("reservation_conflicts", "gte", 1)] },
  { templateId: "A069", name: "Viagem sem finalidade", category: "Utilização", description: "Viagem sem motivo/finalidade registrado.", severity: "low", entity: "vehicle", defaultConditions: [C("trips_without_purpose", "gte", 1)] },
  { templateId: "A070", name: "Viagem sem centro de custo", category: "Utilização", description: "Viagem sem centro de custo obrigatório.", severity: "low", entity: "vehicle", defaultConditions: [C("trips_without_cost_center", "gte", 1)] },
  { templateId: "A087", name: "Competência inconsistente", category: "Financeiro", description: "Despesa cuja competência difere do mês de lançamento.", severity: "medium", entity: "vehicle", defaultConditions: [C("expense_competence_mismatch", "gte", 1)] },
  { templateId: "A089", name: "Custo fixo em veículo ocioso", category: "Financeiro", description: "Ocioso ≥7 dias com custo fixo (seguro/licenciamento) no mês.", severity: "medium", entity: "vehicle", defaultConditions: [C("days_since_last_use", "gte", 7), C("idle_fixed_cost_cents", "gt", 0)] },
  { templateId: "A090", name: "Reajuste de contrato próximo", category: "Financeiro", description: "Documento de contrato/reajuste vencendo em ≤30 dias.", severity: "medium", entity: "vehicle", defaultConditions: [C("days_until_contract_expiry", "lte", 30), C("days_until_contract_expiry", "gte", 0)] },
  { templateId: "A095", name: "Renovação planejada", category: "Financeiro", description: "Veículo com 8+ anos (horizonte de troca a avaliar).", severity: "low", entity: "vehicle", defaultConditions: [C("vehicle_age_years", "gte", 8)] },
  { templateId: "A100", name: "Infração sem condutor", category: "Multas e sinistros", description: "Multas sem identificação do condutor.", severity: "medium", entity: "org", defaultConditions: [C("violations_without_driver", "gte", 1)] },
  { templateId: "A103", name: "Sinistro sem atualização", category: "Multas e sinistros", description: "Sinistro aberto há mais de 72h.", severity: "medium", entity: "vehicle", defaultConditions: [C("stale_incidents", "gte", 1)] },
  { templateId: "A108", name: "Utilização fora de horário", category: "Telemetria", description: "Eventos de telemetria fora da janela 06h–22h em 7 dias.", severity: "low", entity: "vehicle", defaultConditions: [C("telemetry_out_of_hours_7d", "gte", 1)] },
  { templateId: "A113", name: "Integração de telemetria atrasada", category: "Qualidade", description: "Veículos com último evento há mais de 24h (havendo eventos).", severity: "medium", entity: "org", defaultConditions: [C("telemetry_stale_vehicles", "gte", 1)] },
  { templateId: "A115", name: "Cadastro incompleto", category: "Qualidade", description: "Veículos sem campos obrigatórios (placa/renavam/marca/proprietário).", severity: "low", entity: "org", defaultConditions: [C("incomplete_vehicles", "gte", 1)] },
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

function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}

async function vehicleMetrics(
  orgId: string,
  vehicle: StoredVeiculo,
): Promise<Record<string, number | null>> {
  const metrics: Record<string, number | null> = {};
  const fuelAll = await db.listFuelEntries(orgId, vehicle.id);
  const entries = fuelAll.slice().sort((a, b) => a.odometerKm - b.odometerKm);
  const byDate = fuelAll.slice().sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const now = Date.now();

  // Ciclos cheio→cheio (A001/A012)
  const asEntries = entries.map<FuelEntryLike>((f) => ({ odometerKm: f.odometerKm, liters: f.liters, fullTank: f.fullTank }));
  const cycles: Array<{ distanceKm: number; liters: number; l100: number }> = [];
  let start = -1;
  for (let i = 0; i < asEntries.length; i++) {
    if (!asEntries[i].fullTank) continue;
    if (start >= 0) {
      const cycle = fuelCycle(asEntries.slice(start, i + 1));
      if (cycle) cycles.push({ distanceKm: cycle.distanceKm, liters: cycle.liters, l100: cycle.litersPer100Km });
    }
    start = i;
  }
  const currentCycle = cycles[cycles.length - 1];
  const baselineCycles = cycles.slice(0, -1);
  const baselineLiters = baselineCycles.reduce((s, c) => s + c.liters, 0);
  const baselineDistanceKm = baselineCycles.reduce((s, c) => s + c.distanceKm, 0);
  metrics.valid_fuel_cycles = cycles.length;
  metrics.distance_km = currentCycle?.distanceKm ?? null;
  metrics.km_per_liter_latest = currentCycle ? currentCycle.distanceKm / currentCycle.liters : null;
  metrics.fuel_l_per_100km_deviation_pct =
    currentCycle && baselineDistanceKm > 0
      ? (currentCycle.l100 / ((100 * baselineLiters) / baselineDistanceKm) - 1) * 100
      : null;

  // A002
  metrics.liters_latest = entries.length ? entries[entries.length - 1].liters : null;

  // A004 duplicado (veículo+data+valor+litros) entre lançamentos
  const signatures = new Map<string, number>();
  for (const f of fuelAll) {
    const key = `${f.occurredAt.slice(0, 10)}|${f.totalCents}|${f.liters}`;
    signatures.set(key, (signatures.get(key) ?? 0) + 1);
  }
  metrics.duplicate_fuel_count = [...signatures.values()].filter((n) => n > 1).length;

  // A005 sem comprovante >24h
  metrics.fuel_without_receipt_24h = fuelAll.filter(
    (f) => !f.hasReceipt && now - new Date(f.occurredAt).getTime() > 86_400_000,
  ).length;

  // A006 regressão de hodômetro na ordem temporal
  let regressions = 0;
  for (let i = 1; i < byDate.length; i++) if (byDate[i].odometerKm < byDate[i - 1].odometerKm) regressions++;
  metrics.odometer_regressions = regressions;

  // A007 intervalo mínimo entre abastecimentos
  let minInterval: number | null = null;
  for (let i = 1; i < byDate.length; i++) {
    const mins = (new Date(byDate[i].occurredAt).getTime() - new Date(byDate[i - 1].occurredAt).getTime()) / 60_000;
    if (minInterval === null || mins < minInterval) minInterval = mins;
  }
  metrics.min_fuel_interval_minutes = minInterval;

  // A011 gasto mensal de combustível (mês corrente)
  const monthPrefix = new Date(now).toISOString().slice(0, 7);
  metrics.monthly_fuel_cents = fuelAll
    .filter((f) => f.occurredAt.startsWith(monthPrefix))
    .reduce((s, f) => s + f.totalCents, 0);

  // Dias desde último uso/leitura
  const lastAt = byDate.length ? new Date(byDate[byDate.length - 1].occurredAt).getTime() : null;
  metrics.days_since_last_use = lastAt === null ? null : Math.floor((now - lastAt) / 86_400_000);
  metrics.days_since_last_reading = metrics.days_since_last_use;

  // Manutenção (A016–A019): plano mais crítico do veículo
  const plans = (await db.listMaintenancePlans(orgId)).filter((p) => p.vehicleId === vehicle.id);
  let kmRemaining: number | null = null;
  let daysRemaining: number | null = null;
  let overdue = 0;
  for (const plan of plans) {
    if (plan.intervalKm != null) {
      const remaining = (plan.lastServiceKm ?? 0) + plan.intervalKm - (vehicle.odometerKm ?? 0);
      kmRemaining = kmRemaining === null ? remaining : Math.min(kmRemaining, remaining);
    }
    if (plan.intervalDays != null) {
      const last = plan.lastServiceAt ? parseDate(plan.lastServiceAt) : null;
      if (last) {
        const deadline = new Date(last.getTime() + plan.intervalDays * 86_400_000);
        const rem = daysBetween(new Date(now), deadline);
        daysRemaining = daysRemaining === null ? rem : Math.min(daysRemaining, rem);
      }
    }
    const deadlineDate = plan.lastServiceAt && plan.intervalDays != null
      ? new Date(parseDate(plan.lastServiceAt)!.getTime() + plan.intervalDays * 86_400_000)
      : null;
    if (maintenanceDue(vehicle.odometerKm ?? 0, plan.intervalKm != null ? (plan.lastServiceKm ?? 0) + plan.intervalKm : null, new Date(now), deadlineDate)) {
      overdue += 1;
    }
  }
  metrics.km_remaining_to_service = kmRemaining;
  metrics.days_remaining_to_service = daysRemaining;
  metrics.maintenance_overdue_count = plans.length ? overdue : null;

  // A023 OS atrasadas (dueAt vencido e aberta)
  const orders = (await db.listWorkOrders(orgId)).filter((w) => w.vehicleId === vehicle.id);
  metrics.open_work_order_overdue_count = orders.filter(
    (w) => w.dueAt && ["draft", "pending_approval", "approved", "in_progress"].includes(w.status) && new Date(w.dueAt).getTime() < now,
  ).length;

  // Documentos do veículo (A045/A047/A050)
  const docs = (await db.listFleetDocuments(orgId)).filter((d) => d.holderType === "vehicle" && d.holderId === vehicle.id);
  const minDaysFor = (kindPrefixes: string[]) => {
    let min: number | null = null;
    for (const d of docs.filter((x) => kindPrefixes.includes(x.kind.toLowerCase()))) {
      const date = parseDate(d.validUntil);
      if (!date) continue;
      const days = daysBetween(new Date(now), date);
      min = min === null ? days : Math.min(min, days);
    }
    return min;
  };
  metrics.days_until_crlv_expiry = minDaysFor(["crlv", "licenciamento"]);
  metrics.days_until_insurance_expiry = minDaysFor(["seguro"]);
  const requiredKinds = ["crlv", "seguro"];
  metrics.required_documents_missing = requiredKinds.filter(
    (k) => !docs.some((d) => d.kind.toLowerCase() === k),
  ).length;

  // A054 sem condutor atribuído
  metrics.unassigned_vehicle = vehicle.motoristaId ? 0 : 1;

  // Financeiro por veículo (A081–A086)
  const expenses = (await db.listExpenses(orgId)).filter((e) => e.vehicleId === vehicle.id);
  const totalDistance = entries.length >= 2 ? Math.max(...entries.map((e) => e.odometerKm)) - Math.min(...entries.map((e) => e.odometerKm)) : 0;
  metrics.distance_km_total = totalDistance || null;
  metrics.cost_per_km_cents =
    totalDistance > 0 && expenses.length ? expenses.reduce((s, e) => s + e.amountCents, 0) / totalDistance : null;
  metrics.monthly_expense_cents = expenses
    .filter((e) => e.competence === monthPrefix)
    .reduce((s, e) => s + e.amountCents, 0);
  const expSigs = new Map<string, number>();
  for (const e of expenses) {
    const key = `${e.supplier ?? ""}|${e.amountCents}|${e.description}`;
    expSigs.set(key, (expSigs.get(key) ?? 0) + 1);
  }
  metrics.duplicate_expense_count = [...expSigs.values()].filter((n) => n > 1).length;
  metrics.expense_without_receipt_24h = expenses.filter(
    (e) => !e.hasReceipt && now - new Date(e.createdAt).getTime() > 86_400_000,
  ).length;
  metrics.expense_without_cost_center = expenses.filter((e) => !e.costCenter).length;
  metrics.max_expense_cents = expenses.length ? Math.max(...expenses.map((e) => e.amountCents)) : null;

  // Pneus (A031/A033/A036/A040)
  const tires = (await db.listTires(orgId)).filter((x) => x.vehicleId === vehicle.id && x.status === "mounted");
  const treadValues = tires.map((x) => x.treadDepthMm).filter((v): v is number => v != null);
  metrics.min_tread_depth_mm = treadValues.length ? Math.min(...treadValues) : null;
  const mountKms = tires.map((x) => x.mountedAtKm).filter((v): v is number => v != null);
  metrics.km_since_tire_mount = mountKms.length ? (vehicle.odometerKm ?? 0) - Math.min(...mountKms) : null;
  const tireMovements = (await db.listTireMovements(orgId)).filter((m) => m.vehicleId === vehicle.id || tireIdsForVehicle(tires, m));
  const inspections = tireMovements.filter((m) => m.type === "inspect");
  metrics.days_since_tire_inspection = inspections.length
    ? daysBetween(new Date(Math.max(...inspections.map((m) => new Date(m.occurredAt).getTime()))), new Date(now))
    : null;
  metrics.tire_removal_without_reason = tireMovements.filter((m) => m.type === "unmount" && !m.reason?.trim()).length;

  // Reservas (A065/A067)
  const reservations = (await db.listReservations(orgId)).filter((r) => r.vehicleId === vehicle.id && ["requested", "approved"].includes(r.status));
  const upcoming = reservations.map((r) => Math.floor((new Date(r.startAt).getTime() - now) / 60_000)).filter((m) => m >= 0);
  metrics.minutes_until_next_reservation = upcoming.length ? Math.min(...upcoming) : null;
  metrics.overdue_reservations = reservations.filter((r) => r.status === "approved" && new Date(r.endAt).getTime() < now).length;

  // Extras por veículo (A008/A013/A022/A027/A030/A032/A034/A038/A046/A048/A049/A062/A066/A069/A070/A087/A089/A090/A095/A103)
  const latestFuel = byDate[byDate.length - 1];
  metrics.fuel_type_mismatch_latest =
    latestFuel && vehicle.fuelType ? (latestFuel.fuelType.toLowerCase() !== vehicle.fuelType.toLowerCase() ? 1 : 0) : null;
  metrics.fuel_on_unavailable_latest =
    latestFuel && ["maintenance", "blocked"].includes(vehicle.status ?? "") ? 1 : 0;
  const openOrders = orders.filter((w) => ["draft", "pending_approval", "approved", "in_progress", "awaiting_check"].includes(w.status));
  metrics.open_work_order_stale_count = openOrders.filter((w) => now - new Date(w.openedAt).getTime() > 48 * 3_600_000).length;
  metrics.oldest_open_work_order_days = openOrders.length
    ? Math.floor((now - Math.min(...openOrders.map((w) => new Date(w.openedAt).getTime()))) / 86_400_000)
    : 0;
  const maintExpenses = expenses.filter((e) => /manuten/i.test(e.category));
  metrics.maintenance_cost_per_km_cents =
    totalDistance > 0 && maintExpenses.length ? maintExpenses.reduce((s, e) => s + e.amountCents, 0) / totalDistance : null;
  metrics.tire_pressure_out_of_range = tires.filter((x) => x.pressurePsi != null && (x.pressurePsi < 28 || x.pressurePsi > 44)).length;
  metrics.tire_km_inconsistent_count = tires.filter((x) => x.mountedAtKm != null && x.mountedAtKm > (vehicle.odometerKm ?? 0)).length;
  metrics.tire_recap_limit_count = tires.filter((x) => x.recapCount >= 2).length;
  metrics.days_until_ipva_expiry = minDaysFor(["ipva"]);
  metrics.days_until_lease_expiry = minDaysFor(["locação", "locacao"]);
  metrics.days_until_inspection_expiry = minDaysFor(["inspeção", "inspecao", "vistoria"]);
  metrics.days_until_contract_expiry = minDaysFor(["contrato", "reajuste"]);
  const allReservations = (await db.listReservations(orgId)).filter((r) => r.vehicleId === vehicle.id && ["requested", "approved"].includes(r.status));
  let conflicts = 0;
  for (let i = 0; i < allReservations.length; i++) {
    for (let j = i + 1; j < allReservations.length; j++) {
      const a = allReservations[i], b = allReservations[j];
      if (Date.parse(a.startAt) < Date.parse(b.endAt) && Date.parse(b.startAt) < Date.parse(a.endAt)) conflicts++;
    }
  }
  metrics.reservation_conflicts = conflicts;
  const vehicleTrips = (await db.listTrips(orgId)).filter((t) => t.vehicleId === vehicle.id);
  metrics.trips_without_purpose = vehicleTrips.filter((t) => !t.purpose?.trim()).length;
  metrics.trips_without_cost_center = vehicleTrips.filter((t) => !t.costCenter?.trim()).length;
  metrics.expense_competence_mismatch = expenses.filter((e) => e.competence !== e.createdAt.slice(0, 7)).length;
  metrics.idle_fixed_cost_cents = expenses
    .filter((e) => /seguro|licenc/i.test(e.category))
    .reduce((s, e) => s + e.amountCents, 0);
  const year = vehicle.anoFabricacao ? Number.parseInt(vehicle.anoFabricacao.slice(0, 4), 10) : NaN;
  metrics.vehicle_age_years = Number.isFinite(year) ? new Date().getUTCFullYear() - year : null;
  metrics.stale_incidents = (await db.listIncidents(orgId)).filter(
    (inc) => inc.vehicleId === vehicle.id && inc.status !== "closed" && now - new Date(inc.createdAt).getTime() > 72 * 3_600_000,
  ).length;
  metrics.telemetry_out_of_hours_7d = (await db.listTelemetryEvents(orgId, vehicle.id))
    .filter((e) => now - new Date(e.occurredAt).getTime() <= 7 * 86_400_000)
    .filter((e) => {
      const h = new Date(e.occurredAt).getUTCHours();
      return h < 6 || h >= 22;
    }).length;

  // Telemetria (A104/A105/A111)
  const telemetry = await db.listTelemetryEvents(orgId, vehicle.id);
  const lastTele = telemetry[0];
  metrics.minutes_since_last_telemetry = lastTele
    ? Math.floor((now - new Date(lastTele.occurredAt).getTime()) / 60_000)
    : null;
  const last7d = telemetry.filter((e) => now - new Date(e.occurredAt).getTime() <= 7 * 86_400_000);
  const speeds = last7d.map((e) => e.speedKmh).filter((v): v is number => v != null);
  metrics.max_speed_7d = speeds.length ? Math.max(...speeds) : null;
  metrics.diagnostic_events_7d = last7d.filter((e) => e.diagnosticCode).length;

  // Checklist (A075)
  const checklists = (await db.listChecklists(orgId)).filter((c) => c.vehicleId === vehicle.id);
  metrics.latest_checklist_critical_failures = checklists.length ? checklists[0].criticalFailures : null;

  return metrics;
}

function tireIdsForVehicle(tires: Array<{ id: string }>, movement: { tireId: string }): boolean {
  return tires.some((x) => x.id === movement.tireId);
}

async function orgMetrics(orgId: string): Promise<Record<string, number | null>> {
  const vehicles = await db.listVeiculos(orgId);
  const expenses = await db.listExpenses(orgId);
  const now = new Date();
  const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const lastMonth = `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, "0")}`;
  const cur = expenses.filter((e) => e.competence === thisMonth).reduce((s, e) => s + e.amountCents, 0);
  const prev = expenses.filter((e) => e.competence === lastMonth).reduce((s, e) => s + e.amountCents, 0);
  const items = await db.listInventoryItems(orgId);
  const violations = await db.listViolations(orgId);
  const dueWithin7 = (iso?: string) => {
    if (!iso) return false;
    const d = parseDate(iso);
    if (!d) return false;
    const days = daysBetween(new Date(), d);
    return days >= 0 && days <= 7;
  };
  return {
    vehicles_count: vehicles.length,
    operational_cost_variation_pct: prev > 0 && cur > 0 ? ((cur / prev) - 1) * 100 : null,
    stock_low_count: items.filter((i) => i.quantity < i.minQuantity).length,
    violations_indication_due_7d: violations.filter((v) => v.status === "open" && dueWithin7(v.deadlineIndication)).length,
    violations_appeal_due_7d: violations.filter((v) => v.status === "appealed" && dueWithin7(v.deadlineAppeal)).length,
    violations_payment_due_7d: violations.filter((v) => !["paid", "cancelled"].includes(v.status) && dueWithin7(v.deadlinePayment)).length,
    violations_without_driver: violations.filter((v) => !v.driverId).length,
    overdue_occurrences: (await db.listOccurrences(orgId)).filter(
      (o) => o.dueAt && new Date(o.dueAt).getTime() < Date.now() && !["resolved", "discarded"].includes(o.status),
    ).length,
    incomplete_vehicles: vehicles.filter((v) => !v.placa || !v.renavam || !v.marcaModelo || !v.proprietario).length,
    telemetry_stale_vehicles: await (async () => {
      const events = await db.listTelemetryEvents(orgId);
      if (!events.length) return null;
      const latestByVehicle = new Map<string, number>();
      for (const e of events) {
        const t = new Date(e.occurredAt).getTime();
        if (!latestByVehicle.has(e.vehicleId) || t > latestByVehicle.get(e.vehicleId)!) latestByVehicle.set(e.vehicleId, t);
      }
      return vehicles.filter((v) => {
        const last = latestByVehicle.get(v.id);
        return last === undefined || Date.now() - last > 86_400_000;
      }).length;
    })(),
  };
}

export interface EngineResult {
  entityId: string;
  result: "matched" | "not_matched" | "insufficient_data";
  metrics: Record<string, number | null>;
  occurrenceId?: string;
  deduplicated?: boolean;
}

export async function runAutomation(
  ctx: ActorContext,
  automation: StoredAutomation,
  opts: { dryRun?: boolean } = {},
): Promise<{ results: EngineResult[]; dryRun: boolean }> {
  const dryRun = opts.dryRun === true;
  const conditions = conditionsOf(automation);
  const template = AUTOMATION_TEMPLATES.find((t) => t.templateId === automation.templateId);
  const entityKind = template?.entity ?? "vehicle";

  const evaluate = (
    metrics: Record<string, number | null>,
    vehicle?: StoredVeiculo,
  ): "matched" | "not_matched" | "insufficient_data" => {
    // A018 é OU (km OU tempo); demais templates são AND sobre as condições.
    if (automation.templateId === "A018") {
      const km = metrics.km_remaining_to_service;
      const days = metrics.days_remaining_to_service;
      if (km === null && days === null) return "insufficient_data";
      return (km !== null && km <= 500) || (days !== null && days <= 15) ? "matched" : "not_matched";
    }
    let insufficient = false;
    for (const cond of conditions) {
      const actual = metrics[cond.metric];
      if (actual === null || actual === undefined) {
        insufficient = true;
        continue;
      }
      const expected =
        automation.templateId === "A002" && cond.metric === "liters_latest"
          ? (vehicle?.tankCapacityL ?? -1)
          : cond.value;
      if (!compare(actual, cond.operator, expected)) return "not_matched";
    }
    if (automation.templateId === "A002" && (vehicle?.tankCapacityL === null || vehicle?.tankCapacityL === undefined)) {
      insufficient = true;
    }
    return insufficient ? "insufficient_data" : "matched";
  };

  const entities: Array<{ id: string; vehicle?: StoredVeiculo; metrics: Record<string, number | null> }> = [];
  if (entityKind === "org") {
    entities.push({ id: "org", metrics: await orgMetrics(ctx.orgId) });
  } else if (entityKind === "driver") {
    for (const driver of await db.listMotoristas(ctx.orgId)) {
      const expiry = driver.validade ? parseDate(driver.validade) : null;
      const since90 = Date.now() - 90 * 86_400_000;
      const infractions = (await db.listViolations(ctx.orgId)).filter(
        (v) => v.driverId === driver.id && v.status !== "cancelled" && new Date(v.occurredAt).getTime() >= since90,
      ).length;
      const driverDocs = (await db.listFleetDocuments(ctx.orgId)).filter(
        (d) => d.holderType === "driver" && d.holderId === driver.id,
      );
      let certDays: number | null = null;
      for (const d of driverDocs.filter((x) => /certif|curso|treinamento/i.test(x.kind))) {
        const date = parseDate(d.validUntil);
        if (!date) continue;
        const days = daysBetween(new Date(), date);
        certDays = certDays === null ? days : Math.min(certDays, days);
      }
      const assigned = (await db.listVeiculos(ctx.orgId)).some((v) => v.motoristaId === driver.id);
      entities.push({
        id: driver.id,
        metrics: {
          days_until_cnh_expiry: expiry ? daysBetween(new Date(), expiry) : null,
          infractions_90d: infractions,
          days_until_cert_expiry: certDays,
          unassigned_driver: assigned ? 0 : 1,
          driver_term_missing: driverDocs.some((d) => /termo/i.test(d.kind)) ? 0 : 1,
        },
      });
    }
  } else {
    const vehicles = automation.scopeVehicleId
      ? await db.getVeiculo(ctx.orgId, automation.scopeVehicleId).then((v) => (v ? [v] : []))
      : await db.listVeiculos(ctx.orgId);
    for (const vehicle of vehicles) {
      entities.push({ id: vehicle.id, vehicle, metrics: await vehicleMetrics(ctx.orgId, vehicle) });
    }
  }

  const results: EngineResult[] = [];
  for (const entity of entities) {
    const result: EngineResult = {
      entityId: entity.id,
      result: evaluate(entity.metrics, entity.vehicle),
      metrics: entity.metrics,
    };

    if (result.result === "matched" && !dryRun) {
      const dedupKey = `${automation.id}:${entity.id}:${automation.templateId}`;
      const existing = (await db.listOccurrences(ctx.orgId)).find(
        (o) => o.dedupKey === dedupKey && o.status !== "resolved" && o.status !== "discarded",
      );
      if (existing) {
        result.deduplicated = true;
        result.occurrenceId = existing.id;
      } else {
        const dueAt = new Date(Date.now() + (automation.escalationHours ?? 48) * 3_600_000).toISOString();
        const label = entity.vehicle ? ` — ${entity.vehicle.placa}` : "";
        const occ = await db.saveOccurrence({
          orgId: ctx.orgId,
          userId: ctx.id,
          title: `${automation.name}${label}`,
          description: `Automação ${automation.templateId} detectou: ${JSON.stringify(entity.metrics)}`,
          category: template?.category ?? "Automação",
          severity: template?.severity ?? "medium",
          status: "open",
          vehicleId: entity.vehicle?.id,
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
      vehicleId: entity.vehicle?.id,
      result: result.result,
      dryRun,
      evidence: JSON.stringify({ entityId: entity.id, metrics: entity.metrics, occurrenceId: result.occurrenceId ?? null, deduplicated: !!result.deduplicated }),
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
