/**
 * Matemática de frota — port do modelo de referência do pacote
 * SaaS_Gestao_Frotas (simulacao/reference.py), com dinheiro em centavos
 * inteiros e sem floats para lançamentos.
 */

export interface FuelEntryLike {
  odometerKm: number;
  liters: number;
  fullTank: boolean;
}

export interface FuelCycleResult {
  distanceKm: number;
  liters: number;
  kmPerLiter: number;
  litersPer100Km: number;
}

/**
 * Ciclo válido: começa e termina cheio, sem cheio intermediário,
 * hodômetro não decrescente. Litros contam só após o primeiro cheio.
 */
export function fuelCycle(entries: FuelEntryLike[]): FuelCycleResult | null {
  if (entries.length < 2) return null;
  if (!entries[0].fullTank || !entries[entries.length - 1].fullTank) return null;
  if (entries.slice(1, -1).some((e) => e.fullTank)) return null;
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].odometerKm < entries[i - 1].odometerKm) return null;
  }
  const distanceKm = entries[entries.length - 1].odometerKm - entries[0].odometerKm;
  const liters = entries.slice(1).reduce((sum, e) => sum + e.liters, 0);
  if (distanceKm <= 0 || liters <= 0) return null;
  return {
    distanceKm,
    liters,
    kmPerLiter: distanceKm / liters,
    litersPer100Km: (100 * liters) / distanceKm,
  };
}

export type Evaluation = "matched" | "not_matched" | "insufficient_data";

/** A001: desvio de consumo vs baseline (limiar >20%, ≥3 ciclos, ≥300 km). Sem amostra, nunca acusa. */
export function consumptionAnomaly(
  currentLitersPer100Km: number | null,
  baselineLitersPer100Km: number | null,
  cycles: number,
  distanceKm: number,
  thresholdPct = 20,
): Evaluation {
  if (
    currentLitersPer100Km === null ||
    baselineLitersPer100Km === null ||
    baselineLitersPer100Km <= 0 ||
    cycles < 3 ||
    distanceKm < 300
  ) {
    return "insufficient_data";
  }
  const pct = (currentLitersPer100Km / baselineLitersPer100Km - 1) * 100;
  return pct > thresholdPct ? "matched" : "not_matched";
}

/** A002: volume acima da capacidade do tanque (igualdade não alerta). */
export function overTank(liters: number, capacityLiters: number | null): Evaluation {
  if (capacityLiters === null || capacityLiters <= 0) return "insufficient_data";
  return liters > capacityLiters ? "matched" : "not_matched";
}

/** Custo/km em centavos/km arredondado (S07: R$82.450/58.063km = R$1,42/km). Zero km → nulo. */
export function costPerKmCents(totalCostCents: number, distanceKm: number): number | null {
  if (distanceKm <= 0) return null;
  return Math.round(totalCostCents / distanceKm);
}

/** Preço efetivo em centavos/L (S05: R$280/45L = 622 centavos/L). */
export function priceCentsPerLiter(totalCents: number, liters: number): number | null {
  if (liters <= 0) return null;
  return Math.round(totalCents / liters);
}

/** Rateio em centavos com soma exata (S08: 10000 em 3 = [3334,3333,3333]). */
export function splitCents(totalCents: number, parts: number): number[] {
  if (parts <= 0) return [];
  const base = Math.floor(totalCents / parts);
  const remainder = totalCents - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** Distância válida entre leituras; regressão sem troca de medidor é inválida (null). */
export function meterDelta(previousKm: number, newKm: number): number | null {
  return newKm >= previousKm ? newKm - previousKm : null;
}

/** Documento vencendo na janela [0, days] (passado não conta como "próximo"). */
export function documentDue(today: Date, expiry: Date, withinDays: number): boolean {
  const diff = Math.floor((startOfDay(expiry).getTime() - startOfDay(today).getTime()) / 86_400_000);
  return diff >= 0 && diff <= withinDays;
}

export function startOfDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Manutenção devida por km OU data — o primeiro limite atingido (S10). */
export function maintenanceDue(currentKm: number, limitKm: number | null, today: Date, deadline: Date | null): boolean {
  if (limitKm !== null && currentKm >= limitKm) return true;
  if (deadline && startOfDay(today).getTime() >= startOfDay(deadline).getTime()) return true;
  return false;
}

/** Sobreposição de intervalos [início, fim): encostar não sobrepõe (S14). */
export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** TCO simplificado do modelo de referência, em centavos. */
export function tcoCents(acquisitionCents: number, residualCents: number, operationCents: number, interestCents: number): number {
  return acquisitionCents - residualCents + operationCents + interestCents;
}
