import crypto from "node:crypto";
import { db, type StoredAutomation, type StoredVeiculo } from "./db";
import { fuelCycle, type FuelEntryLike } from "./fleet-math";
import { maintenanceDue } from "./fleet-math";
import { parseDate } from "./rules";
import { checkRecall, recallCounts } from "./recall-client";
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
  { templateId: "A003", name: "Preço acima da referência", category: "Combustível", description: "Preço efetivo do último abastecimento acima da referência configurada na condição (centavos/L).", severity: "medium", entity: "vehicle", defaultConditions: [C("fuel_price_latest_cents_per_liter", "gt", 700)] },
  { templateId: "A009", name: "Abastecimento fora do horário", category: "Combustível", description: "Abastecimento fora da janela 06h–22h (UTC) nos últimos 30 dias.", severity: "low", entity: "vehicle", defaultConditions: [C("fuel_out_of_hours_count", "gte", 1)] },
  { templateId: "A010", name: "Abastecimento fora da região", category: "Combustível", description: "Posto informado fora da filial/região do veículo.", severity: "low", entity: "vehicle", defaultConditions: [C("fuel_outside_region_count", "gte", 1)] },
  { templateId: "A014", name: "Comprovante divergente", category: "Combustível", description: "Total do comprovante difere do lançamento em mais de R$0,01.", severity: "medium", entity: "vehicle", defaultConditions: [C("fuel_receipt_mismatch_count", "gte", 1)] },
  { templateId: "A015", name: "Taxas de cartão combustível", category: "Combustível", description: "Taxa adicional registrada em abastecimento no mês.", severity: "low", entity: "vehicle", defaultConditions: [C("fuel_card_fees_cents", "gt", 0)] },
  { templateId: "A020", name: "Manutenção por horímetro", category: "Manutenção", description: "Horas restantes para o plano por horímetro ≤20 e ≥0.", severity: "medium", entity: "vehicle", defaultConditions: [C("hours_remaining_to_service", "lte", 20), C("hours_remaining_to_service", "gte", 0)] },
  { templateId: "A021", name: "Falhas recorrentes", category: "Manutenção", description: "≥3 OS corretivas em 60 dias no mesmo veículo.", severity: "high", entity: "vehicle", defaultConditions: [C("corrective_60d_count", "gte", 3)] },
  { templateId: "A024", name: "Manutenção acima do orçamento", category: "Manutenção", description: "Custo realizado acima do orçamento aprovado em alguma OS.", severity: "high", entity: "vehicle", defaultConditions: [C("work_order_over_budget_count", "gte", 1)] },
  { templateId: "A026", name: "Liberação sem checklist", category: "Manutenção", description: "OS concluída sem checklist posterior de liberação.", severity: "medium", entity: "vehicle", defaultConditions: [C("completed_wo_without_checklist", "gte", 1)] },
  { templateId: "A028", name: "Próxima revisão não atualizada", category: "Manutenção", description: "OS concluída sem atualizar o plano (último serviço anterior ao encerramento).", severity: "low", entity: "vehicle", defaultConditions: [C("completed_wo_without_plan_update", "gte", 1)] },
  { templateId: "A029", name: "Manutenção sem comprovante", category: "Manutenção", description: "OS encerrada sem documento há mais de 24h.", severity: "low", entity: "vehicle", defaultConditions: [C("completed_wo_without_receipt_24h", "gte", 1)] },
  { templateId: "A035", name: "Custo do pneu elevado", category: "Pneus", description: "Custo/km do pneu montado acima da meta na condição (centavos).", severity: "low", entity: "vehicle", defaultConditions: [C("tire_cost_per_km_cents", "gt", 50)] },
  { templateId: "A037", name: "Desgaste irregular", category: "Pneus", description: "Inspeção classificada como irregular (motivo).", severity: "medium", entity: "vehicle", defaultConditions: [C("irregular_wear_count", "gte", 1)] },
  { templateId: "A044", name: "Categoria da CNH incompatível", category: "Documentação", description: "Categoria do condutor atribuído não contém a exigida pelo veículo.", severity: "high", entity: "vehicle", defaultConditions: [C("assigned_driver_incompatible", "eq", 1)] },
  { templateId: "A055", name: "Checklist pendente", category: "Motoristas", description: "Reserva aprovada para hoje sem checklist do veículo.", severity: "medium", entity: "vehicle", defaultConditions: [C("reservations_without_checklist_today", "gte", 1)] },
  { templateId: "A057", name: "Ocorrências recorrentes do motorista", category: "Motoristas", description: "≥3 ocorrências em veículos atribuídos ao motorista em 60 dias.", severity: "medium", entity: "driver", defaultConditions: [C("driver_occurrences_60d", "gte", 3)] },
  { templateId: "A058", name: "Uso simultâneo incompatível", category: "Motoristas", description: "Viagens sobrepostas do mesmo motorista.", severity: "high", entity: "driver", defaultConditions: [C("driver_trip_overlaps", "gte", 1)] },
  { templateId: "A060", name: "Treinamento pendente", category: "Motoristas", description: "Documento de treinamento ausente para o motorista.", severity: "medium", entity: "driver", defaultConditions: [C("driver_training_missing", "eq", 1)] },
  { templateId: "A061", name: "Jornada acima do limite", category: "Motoristas", description: "Maior soma diária de horas de viagem acima do limite configurado.", severity: "high", entity: "driver", defaultConditions: [C("max_journey_hours_day", "gt", 10)] },
  { templateId: "A064", name: "Utilização abaixo da meta", category: "Utilização", description: "Horas de viagem em 30 dias abaixo da meta (%) na condição, com viagens registradas.", severity: "low", entity: "vehicle", defaultConditions: [C("utilization_pct_30d", "lt", 20)] },
  { templateId: "A068", name: "Devolução sem hodômetro", category: "Utilização", description: "Viagem encerrada sem km final.", severity: "medium", entity: "vehicle", defaultConditions: [C("trips_without_final_km", "gte", 1)] },
  { templateId: "A071", name: "Km da viagem incompatível", category: "Utilização", description: "Distância da viagem difere >30% da variação de hodômetro nos abastecimentos do período.", severity: "medium", entity: "vehicle", defaultConditions: [C("trip_km_mismatch_count", "gte", 1)] },
  { templateId: "A072", name: "Despesas de viagem pendentes", category: "Utilização", description: "Viagem encerrada há >24h sem despesa vinculada ao veículo no período.", severity: "low", entity: "vehicle", defaultConditions: [C("trips_pending_expenses", "gte", 1)] },
  { templateId: "A073", name: "Checklist de retirada ausente", category: "Checklist", description: "Reserva aprovada começando em ≤60 min sem checklist hoje.", severity: "medium", entity: "vehicle", defaultConditions: [C("reservations_starting_without_checklist", "gte", 1)] },
  { templateId: "A074", name: "Checklist de devolução ausente", category: "Checklist", description: "Viagem encerrada hoje sem checklist do veículo hoje.", severity: "medium", entity: "vehicle", defaultConditions: [C("closed_trips_without_checklist_today", "gte", 1)] },
  { templateId: "A076", name: "Nova avaria", category: "Checklist", description: "Falha de avaria/dano no último checklist que não existia no anterior.", severity: "medium", entity: "vehicle", defaultConditions: [C("new_damage_count", "gte", 1)] },
  { templateId: "A077", name: "Foto obrigatória ausente", category: "Checklist", description: "Último checklist exigia foto e não tem registro.", severity: "low", entity: "vehicle", defaultConditions: [C("checklist_photo_missing_latest", "gte", 1)] },
  { templateId: "A078", name: "Defeito recorrente", category: "Checklist", description: "Mesmo item falhou nos dois últimos checklists.", severity: "medium", entity: "vehicle", defaultConditions: [C("recurring_defect_count", "gte", 1)] },
  { templateId: "A080", name: "Conservação inadequada", category: "Checklist", description: "Item de conservação falhou no último checklist.", severity: "low", entity: "vehicle", defaultConditions: [C("conservation_fail_latest", "gte", 1)] },
  { templateId: "A088", name: "Reajuste de fornecedor alto", category: "Financeiro", description: "Gasto médio mensal com fornecedor > condição vs mês anterior.", severity: "medium", entity: "vehicle", defaultConditions: [C("supplier_readjustment_pct", "gt", 20)] },
  { templateId: "A091", name: "Conciliação combustível × cartão", category: "Financeiro", description: "Comprovante/cartão diverge do lançamento em mais de R$0,01.", severity: "medium", entity: "vehicle", defaultConditions: [C("fuel_card_mismatch_count", "gte", 1)] },
  { templateId: "A092", name: "Custo de projeto elevado", category: "Financeiro", description: "Maior centro de custo no mês acima do configurado (centavos).", severity: "medium", entity: "vehicle", defaultConditions: [C("max_cost_center_expense_cents", "gt", 500000)] },
  { templateId: "A094", name: "Manutenção antieconômica", category: "Financeiro", description: "Manutenção acumulada (12m) acima do configurado — sinal de renovação a avaliar.", severity: "medium", entity: "vehicle", defaultConditions: [C("maintenance_cost_12m_cents", "gt", 1000000)] },
  { templateId: "A096", name: "Nova multa integrada", category: "Multas e sinistros", description: "Multa com ID externo registrada nas últimas 24h.", severity: "medium", entity: "org", defaultConditions: [C("new_violations_24h", "gte", 1)] },
  { templateId: "A101", name: "Sinistro sem aviso à seguradora", category: "Multas e sinistros", description: "Acidente aberto há >24h sem seguradora indicada.", severity: "high", entity: "vehicle", defaultConditions: [C("incidents_without_insurer_24h", "gte", 1)] },
  { templateId: "A102", name: "Sinistro incompleto", category: "Multas e sinistros", description: "Sinistro sem franquia/custos registrados.", severity: "low", entity: "vehicle", defaultConditions: [C("incomplete_incidents", "gte", 1)] },
  { templateId: "A106", name: "Motor ocioso (telemetria)", category: "Telemetria", description: "≥3 amostras com ignição ligada e velocidade zero em 7 dias.", severity: "low", entity: "vehicle", defaultConditions: [C("idle_engine_samples_7d", "gte", 3)] },
  { templateId: "A107", name: "Saída da cerca virtual", category: "Telemetria", description: "Última posição a mais de X km da base do veículo (condição).", severity: "high", entity: "vehicle", defaultConditions: [C("distance_to_base_km", "gt", 50)] },
  { templateId: "A109", name: "Divergência GPS × hodômetro", category: "Telemetria", description: "Hodômetro da telemetria difere do veículo em >10%.", severity: "medium", entity: "vehicle", defaultConditions: [C("telemetry_odometer_divergence_pct", "gt", 10)] },
  { templateId: "A110", name: "Velocidade recorrente (proxy de condução)", category: "Telemetria", description: "≥3 amostras acima do limite configurado em 7 dias.", severity: "high", entity: "vehicle", defaultConditions: [C("speeding_events_7d", "gte", 3)] },
  { templateId: "A114", name: "Lançamento retroativo", category: "Qualidade", description: "Despesa lançada com competência de meses anteriores.", severity: "medium", entity: "vehicle", defaultConditions: [C("backdated_expenses", "gte", 1)] },
  { templateId: "A116", name: "Falhas de automação", category: "Qualidade", description: "Execuções com erro registradas na organização.", severity: "medium", entity: "org", defaultConditions: [C("automation_error_runs", "gte", 3)] },
  { templateId: "A120", name: "Eficiência trimestral", category: "Inteligência gerencial", description: "Trimestre com dados válidos de consumo (ciclos).", severity: "low", entity: "org", defaultConditions: [C("quarterly_fuel_cycles", "gte", 1)] },
  { templateId: "A052", name: "Recall identificado", category: "Documentação", description: "API recall.consulta.dev.br (base Procon-SP): correspondência confirmada (chassi/modelo+ano) de recall para o veículo.", severity: "critical", entity: "vehicle", defaultConditions: [C("recall_confirmed_matches", "gte", 1)] },
  { templateId: "A025", name: "Reparo repetido na garantia", category: "Manutenção", description: "Mesmo componente com nova OS concluída em até 90 dias da anterior.", severity: "high", entity: "vehicle", defaultConditions: [C("warranty_repeat_count", "gte", 1)] },
  { templateId: "A079", name: "Checklist inconsistente", category: "Checklist", description: "Mesmo item com resultados conflitantes no último checklist.", severity: "medium", entity: "vehicle", defaultConditions: [C("checklist_inconsistent_count", "gte", 1)] },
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
  templateId: string,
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
  const completedWithComponent = orders
    .filter((w) => w.status === "completed" && w.component?.trim() && w.closedAt)
    .sort((a, b) => (a.closedAt!).localeCompare(b.closedAt!));
  let warrantyRepeats = 0;
  for (let i = 1; i < completedWithComponent.length; i++) {
    const prev = completedWithComponent[i - 1];
    const cur = completedWithComponent[i];
    const sameComponent = prev.component!.toLowerCase() === cur.component!.toLowerCase();
    const days = (new Date(cur.closedAt!).getTime() - new Date(prev.closedAt!).getTime()) / 86_400_000;
    if (sameComponent && days <= 90) warrantyRepeats++;
  }
  metrics.warranty_repeat_count = warrantyRepeats;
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

  // Extras configuráveis (A003/A009/A010/A014/A015/A020/A021/A024/A026/A028/A029/A035/A037/A044/A055/A064/A068-A074/A076-A080/A088/A091/A092/A094/A101/A102/A106-A110/A114)
  const latestFuelFull = byDate[byDate.length - 1];
  metrics.fuel_price_latest_cents_per_liter = latestFuelFull && latestFuelFull.liters > 0
    ? Math.round(latestFuelFull.totalCents / latestFuelFull.liters)
    : null;
  metrics.fuel_out_of_hours_count = fuelAll.filter((f) => {
    const h = new Date(f.occurredAt).getUTCHours();
    return h < 6 || h >= 22;
  }).length;
  metrics.fuel_outside_region_count = vehicle.branch
    ? fuelAll.filter((f) => f.station && !f.station.toLowerCase().includes(vehicle.branch!.toLowerCase())).length
    : null;
  metrics.fuel_receipt_mismatch_count = fuelAll.filter(
    (f) => f.receiptTotalCents != null && Math.abs(f.receiptTotalCents - f.totalCents) > 1,
  ).length;
  metrics.fuel_card_fees_cents = fuelAll
    .filter((f) => f.occurredAt.startsWith(monthPrefix))
    .reduce((s, f) => s + (f.feeCents ?? 0), 0);
  metrics.fuel_card_mismatch_count = metrics.fuel_receipt_mismatch_count;

  let hoursRemaining: number | null = null;
  for (const plan of plans) {
    if (plan.intervalHours != null) {
      const remaining = (plan.lastServiceHours ?? 0) + plan.intervalHours - (vehicle.engineHours ?? 0);
      hoursRemaining = hoursRemaining === null ? remaining : Math.min(hoursRemaining, remaining);
    }
  }
  metrics.hours_remaining_to_service = hoursRemaining;

  const since60 = now - 60 * 86_400_000;
  metrics.corrective_60d_count = orders.filter(
    (w) => (w.kind ?? "corrective") === "corrective" && new Date(w.openedAt).getTime() >= since60,
  ).length;
  metrics.work_order_over_budget_count = orders.filter(
    (w) => w.budgetCents != null && (w.actualCostCents ?? 0) > w.budgetCents,
  ).length;

  const vehicleChecklists = (await db.listChecklists(orgId)).filter((c) => c.vehicleId === vehicle.id);
  metrics.completed_wo_without_checklist = orders.filter((w) => {
    if (w.status !== "completed" || !w.closedAt) return false;
    return !vehicleChecklists.some((c) => new Date(c.createdAt).getTime() >= new Date(w.closedAt!).getTime());
  }).length;
  metrics.completed_wo_without_plan_update = orders.filter((w) => {
    if (w.status !== "completed" || !w.planId || !w.closedAt) return false;
    const plan = plans.find((p) => p.id === w.planId);
    return !!plan && (!plan.lastServiceAt || new Date(plan.lastServiceAt).getTime() < new Date(w.closedAt).getTime());
  }).length;
  metrics.completed_wo_without_receipt_24h = orders.filter(
    (w) => ["completed", "cancelled"].includes(w.status) && !w.hasReceipt && w.closedAt && now - new Date(w.closedAt).getTime() > 86_400_000,
  ).length;

  const tireCosts = tires.filter((x) => x.costCents != null && x.mountedAtKm != null && (vehicle.odometerKm ?? 0) > x.mountedAtKm)
    .map((x) => x.costCents! / ((vehicle.odometerKm ?? 0) - x.mountedAtKm!));
  metrics.tire_cost_per_km_cents = tireCosts.length ? Math.max(...tireCosts) : null;
  metrics.irregular_wear_count = (await db.listTireMovements(orgId)).filter(
    (m) => m.vehicleId === vehicle.id && m.type === "inspect" && /irregular/i.test(m.reason ?? ""),
  ).length;

  const assignedDriver = vehicle.motoristaId
    ? (await db.listMotoristas(orgId)).find((d) => d.id === vehicle.motoristaId)
    : undefined;
  metrics.assigned_driver_incompatible =
    vehicle.requiredCategory && assignedDriver
      ? ((assignedDriver.categoria ?? "").toUpperCase().includes(vehicle.requiredCategory.toUpperCase()) ? 0 : 1)
      : vehicle.requiredCategory
        ? null
        : 0;

  const tripsAll = (await db.listTrips(orgId)).filter((t) => t.vehicleId === vehicle.id);
  const todayStr = new Date(now).toISOString().slice(0, 10);
  metrics.reservations_without_checklist_today = reservations.filter(
    (r) => r.startAt.slice(0, 10) === todayStr && !vehicleChecklists.some((c) => c.createdAt.slice(0, 10) === todayStr),
  ).length;
  metrics.reservations_starting_without_checklist = reservations.filter(
    (r) => {
      const diffMin = (new Date(r.startAt).getTime() - now) / 60_000;
      return diffMin >= 0 && diffMin <= 60 && !vehicleChecklists.some((c) => c.createdAt.slice(0, 10) === todayStr);
    },
  ).length;
  const tripHours30 = tripsAll
    .filter((t) => t.endedAt && new Date(t.endedAt).getTime() >= now - 30 * 86_400_000)
    .reduce((s, t) => s + (new Date(t.endedAt!).getTime() - new Date(t.startedAt).getTime()) / 3_600_000, 0);
  metrics.utilization_pct_30d = tripsAll.length ? (tripHours30 / (30 * 24)) * 100 : null;
  metrics.trips_without_final_km = tripsAll.filter((t) => t.status === "closed" && t.kmEnd == null).length;
  let tripKmMismatch = 0;
  for (const t of tripsAll) {
    if (t.status !== "closed" || t.kmEnd == null || !t.endedAt) continue;
    const windowFuel = byDate.filter((f) => f.occurredAt >= t.startedAt && f.occurredAt <= t.endedAt!);
    if (windowFuel.length < 2) continue;
    const ref = Math.max(...windowFuel.map((f) => f.odometerKm)) - Math.min(...windowFuel.map((f) => f.odometerKm));
    const dist = t.kmEnd - t.kmStart;
    if (ref > 0 && dist > 0 && Math.abs(dist - ref) / ref > 0.3) tripKmMismatch++;
  }
  metrics.trip_km_mismatch_count = tripKmMismatch;
  metrics.trips_pending_expenses = tripsAll.filter((t) => {
    if (t.status !== "closed" || !t.endedAt || now - new Date(t.endedAt).getTime() <= 86_400_000) return false;
    return !expenses.some((e) => e.vehicleId === vehicle.id && e.createdAt >= t.endedAt!);
  }).length;
  metrics.closed_trips_without_checklist_today = tripsAll.filter(
    (t) => t.status === "closed" && t.endedAt?.slice(0, 10) === todayStr && !vehicleChecklists.some((c) => c.createdAt.slice(0, 10) === todayStr),
  ).length;

  const parseAnswers = (json: string): Array<{ label: string; result: string; critical?: boolean; photoRequired?: boolean }> => {
    try { return JSON.parse(json) as Array<{ label: string; result: string }>; } catch { return []; }
  };
  const latestChk = vehicleChecklists[0];
  const prevChk = vehicleChecklists[1];
  if (latestChk) {
    const latestAnswers = parseAnswers(latestChk.answersJson);
    const prevLabels = new Set(prevChk ? parseAnswers(prevChk.answersJson).filter((a) => a.result === "fail").map((a) => a.label) : []);
    metrics.new_damage_count = latestAnswers.filter(
      (a) => a.result === "fail" && /avaria|dano|amassad|quebrad/i.test(a.label) && !prevLabels.has(a.label),
    ).length;
    metrics.checklist_photo_missing_latest =
      latestAnswers.some((a) => a.photoRequired) && !latestChk.photoFile ? 1 : 0;
    metrics.conservation_fail_latest = latestAnswers.filter(
      (a) => a.result === "fail" && /conserva/i.test(a.label),
    ).length;
    const byLabel = new Map<string, Set<string>>();
    for (const a of latestAnswers) {
      const set = byLabel.get(a.label) ?? new Set<string>();
      set.add(a.result);
      byLabel.set(a.label, set);
    }
    metrics.checklist_inconsistent_count = [...byLabel.values()].filter((s) => s.size > 1).length;
    if (prevChk) {
      const prevFails = new Set(parseAnswers(prevChk.answersJson).filter((a) => a.result === "fail").map((a) => a.label));
      metrics.recurring_defect_count = latestAnswers.filter((a) => a.result === "fail" && prevFails.has(a.label)).length;
    } else {
      metrics.recurring_defect_count = null;
    }
  } else {
    metrics.new_damage_count = null;
    metrics.checklist_photo_missing_latest = null;
    metrics.conservation_fail_latest = null;
    metrics.recurring_defect_count = null;
    metrics.checklist_inconsistent_count = null;
  }

  const supplierMonthly = new Map<string, { cur: number; prev: number }>();
  const prevMonth = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  for (const e of expenses) {
    if (!e.supplier) continue;
    const entry = supplierMonthly.get(e.supplier) ?? { cur: 0, prev: 0 };
    if (e.competence === monthPrefix) entry.cur += e.amountCents;
    if (e.competence === prevMonth) entry.prev += e.amountCents;
    supplierMonthly.set(e.supplier, entry);
  }
  const readjustments = [...supplierMonthly.values()].filter((v) => v.prev > 0 && v.cur > 0).map((v) => ((v.cur / v.prev) - 1) * 100);
  metrics.supplier_readjustment_pct = readjustments.length ? Math.max(...readjustments) : null;

  const byCostCenter = new Map<string, number>();
  for (const e of expenses) {
    if (e.competence !== monthPrefix || !e.costCenter) continue;
    byCostCenter.set(e.costCenter, (byCostCenter.get(e.costCenter) ?? 0) + e.amountCents);
  }
  metrics.max_cost_center_expense_cents = byCostCenter.size ? Math.max(...byCostCenter.values()) : null;
  metrics.maintenance_cost_12m_cents = maintExpenses
    .filter((e) => now - new Date(e.createdAt).getTime() <= 365 * 86_400_000)
    .reduce((s, e) => s + e.amountCents, 0);
  metrics.expense_competence_mismatch = expenses.filter((e) => e.competence !== e.createdAt.slice(0, 7)).length;

  metrics.incidents_without_insurer_24h = (await db.listIncidents(orgId)).filter(
    (inc) => inc.vehicleId === vehicle.id && inc.status === "open" && !inc.insurer && now - new Date(inc.occurredAt).getTime() > 86_400_000,
  ).length;
  metrics.incomplete_incidents = (await db.listIncidents(orgId)).filter(
    (inc) => inc.vehicleId === vehicle.id && inc.franchiseCents == null,
  ).length;

  // Recall (A052): fonte externa recall.consulta.dev.br; falha = insuficiente, nunca "sem recall".
  // Só consulta a rede quando o template é o A052 (cache de 30 min no cliente).
  if (templateId === "A052") try {
    const recall = await checkRecall({
      chassi: vehicle.chassi,
      marcaModelo: vehicle.marcaModelo,
      anoFabricacao: vehicle.anoFabricacao,
    });
    const counts = recallCounts(recall);
    metrics.recall_confirmed_matches = counts.confirmed;
    metrics.recall_possible_matches = counts.possible;
    metrics.recall_total_matches = counts.total;
    if (vehicle.recallStatus !== recall.status || vehicle.recallMatches !== counts.total) {
      await db.updateVeiculo(orgId, vehicle.id, {
        recallStatus: recall.status,
        recallMatches: counts.total,
        recallCheckedAt: new Date().toISOString(),
      }).catch(() => undefined);
    }
  } catch {
    metrics.recall_confirmed_matches = null;
    metrics.recall_possible_matches = null;
    metrics.recall_total_matches = null;
  }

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
  metrics.idle_engine_samples_7d = last7d.filter((e) => e.ignition === true && (e.speedKmh == null || e.speedKmh === 0)).length;
  metrics.speeding_events_7d = last7d.filter((e) => e.speedKmh != null && e.speedKmh > 110).length;
  if (vehicle.baseLat != null && vehicle.baseLng != null && telemetry[0]) {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(telemetry[0].lat - vehicle.baseLat);
    const dLng = toRad(telemetry[0].lng - vehicle.baseLng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(vehicle.baseLat)) * Math.cos(toRad(telemetry[0].lat)) * Math.sin(dLng / 2) ** 2;
    metrics.distance_to_base_km = 6371 * 2 * Math.asin(Math.sqrt(a));
  } else {
    metrics.distance_to_base_km = null;
  }
  const teleOdometer = telemetry.find((e) => e.odometerKm != null)?.odometerKm;
  metrics.telemetry_odometer_divergence_pct =
    teleOdometer != null && vehicle.odometerKm ? (Math.abs(teleOdometer - vehicle.odometerKm) / vehicle.odometerKm) * 100 : null;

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
    new_violations_24h: violations.filter(
      (v) => v.externalId && Date.now() - new Date(v.occurredAt).getTime() <= 86_400_000,
    ).length,
    automation_error_runs: (await db.listAutomationRuns(orgId, undefined, 200)).filter((r) => r.result === "error").length,
    quarterly_fuel_cycles: await (async () => {
      const allFuel = await db.listFuelEntries(orgId);
      const quarterStart = Date.now() - 90 * 86_400_000;
      return allFuel.filter((f) => new Date(f.occurredAt).getTime() >= quarterStart && f.fullTank).length;
    })(),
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
      const driverVehicles = (await db.listVeiculos(ctx.orgId)).filter((v) => v.motoristaId === driver.id);
      const driverOccurrences = (await db.listOccurrences(ctx.orgId)).filter(
        (o) =>
          o.vehicleId &&
          driverVehicles.some((v) => v.id === o.vehicleId) &&
          Date.now() - new Date(o.createdAt).getTime() <= 60 * 86_400_000,
      ).length;
      const driverTrips = (await db.listTrips(ctx.orgId)).filter((t) => t.driverId === driver.id);
      let tripOverlaps = 0;
      for (let i = 0; i < driverTrips.length; i++) {
        for (let j = i + 1; j < driverTrips.length; j++) {
          const a = driverTrips[i], b = driverTrips[j];
          const aEnd = a.endedAt ?? a.startedAt;
          const bEnd = b.endedAt ?? b.startedAt;
          if (a.startedAt < bEnd && b.startedAt < aEnd) tripOverlaps++;
        }
      }
      const journeyByDay = new Map<string, number>();
      for (const t of driverTrips) {
        if (!t.endedAt) continue;
        const day = t.startedAt.slice(0, 10);
        const hours = (new Date(t.endedAt).getTime() - new Date(t.startedAt).getTime()) / 3_600_000;
        journeyByDay.set(day, (journeyByDay.get(day) ?? 0) + hours);
      }
      entities.push({
        id: driver.id,
        metrics: {
          days_until_cnh_expiry: expiry ? daysBetween(new Date(), expiry) : null,
          infractions_90d: infractions,
          days_until_cert_expiry: certDays,
          unassigned_driver: assigned ? 0 : 1,
          driver_term_missing: driverDocs.some((d) => /termo/i.test(d.kind)) ? 0 : 1,
          driver_occurrences_60d: driverOccurrences,
          driver_trip_overlaps: tripOverlaps,
          driver_training_missing: driverDocs.some((d) => /treinamento/i.test(d.kind)) ? 0 : 1,
          max_journey_hours_day: journeyByDay.size ? Math.max(...journeyByDay.values()) : null,
        },
      });
    }
  } else {
    const vehicles = automation.scopeVehicleId
      ? await db.getVeiculo(ctx.orgId, automation.scopeVehicleId).then((v) => (v ? [v] : []))
      : await db.listVeiculos(ctx.orgId);
    for (const vehicle of vehicles) {
      entities.push({ id: vehicle.id, vehicle, metrics: await vehicleMetrics(ctx.orgId, vehicle, automation.templateId) });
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
