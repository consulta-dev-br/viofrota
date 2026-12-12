import { describe, expect, it } from "vitest";
import {
  consumptionAnomaly,
  costPerKmCents,
  documentDue,
  fuelCycle,
  maintenanceDue,
  meterDelta,
  overlaps,
  overTank,
  priceCentsPerLiter,
  splitCents,
  tcoCents,
} from "./fleet-math";

// Espelho dos cenários S01–S16 de docs/frotas (pacote SaaS_Gestao_Frotas).
describe("fleet-math (referência S01–S16)", () => {
  it("S01 ciclo válido completo→parcial→completo = 10 km/L", () => {
    const cycle = fuelCycle([
      { odometerKm: 1000, liters: 40, fullTank: true },
      { odometerKm: 1200, liters: 20, fullTank: false },
      { odometerKm: 1500, liters: 30, fullTank: true },
    ]);
    expect(cycle?.kmPerLiter).toBe(10);
    expect(cycle?.litersPer100Km).toBe(10);
  });

  it("ciclo inválido sem fechamento cheio retorna null", () => {
    expect(
      fuelCycle([
        { odometerKm: 1000, liters: 40, fullTank: true },
        { odometerKm: 1200, liters: 20, fullTank: false },
      ]),
    ).toBeNull();
  });

  it("S02/S03 anomalia: +25% dispara, exatos +20% não, sem amostra é insuficiente", () => {
    expect(consumptionAnomaly(10, 8, 3, 300)).toBe("matched");
    expect(consumptionAnomaly(9.6, 8, 3, 300)).toBe("not_matched");
    expect(consumptionAnomaly(10, 8, 1, 300)).toBe("insufficient_data");
    expect(consumptionAnomaly(10, 8, 3, 299)).toBe("insufficient_data");
    expect(consumptionAnomaly(10, null, 3, 300)).toBe("insufficient_data");
  });

  it("S04 volume acima do tanque; igualdade não alerta; sem capacidade é insuficiente", () => {
    expect(overTank(72, 55)).toBe("matched");
    expect(overTank(55, 55)).toBe("not_matched");
    expect(overTank(72, null)).toBe("insufficient_data");
  });

  it("S05 preço efetivo R$280/45L = 622 centavos/L", () => {
    expect(priceCentsPerLiter(28000, 45)).toBe(622);
    expect(priceCentsPerLiter(28000, 0)).toBeNull();
  });

  it("S06 hodômetro acima de 1 milhão é válido; regressão não", () => {
    expect(meterDelta(999900, 1000020)).toBe(120);
    expect(meterDelta(1000, 999)).toBeNull();
  });

  it("S07 custo/km R$1,42 e zero km nulo", () => {
    expect(costPerKmCents(8245000, 58063)).toBe(142);
    expect(costPerKmCents(100, 0)).toBeNull();
  });

  it("S08 rateio soma exata", () => {
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitCents(10000, 3).reduce((a, b) => a + b, 0)).toBe(10000);
  });

  it("S09 documento a 7 dias alerta; vencido não entra no 'próximo'", () => {
    expect(documentDue(new Date(Date.UTC(2026, 11, 12)), new Date(Date.UTC(2026, 11, 19)), 7)).toBe(true);
    expect(documentDue(new Date(Date.UTC(2026, 11, 12)), new Date(Date.UTC(2026, 11, 11)), 7)).toBe(false);
  });

  it("S10 manutenção por km OU data (primeiro limite)", () => {
    expect(maintenanceDue(5000, 5000, new Date(Date.UTC(2026, 11, 12)), new Date(Date.UTC(2027, 0, 1)))).toBe(true);
    expect(maintenanceDue(4999, 5000, new Date(Date.UTC(2026, 11, 12)), new Date(Date.UTC(2027, 0, 1)))).toBe(false);
    expect(maintenanceDue(10, null, new Date(Date.UTC(2027, 0, 1)), new Date(Date.UTC(2027, 0, 1)))).toBe(true);
  });

  it("S14 reservas encostadas não sobrepõem; cruzadas sim", () => {
    expect(overlaps(10, 11, 11, 12)).toBe(false);
    expect(overlaps(10, 11, 10.5, 11.5)).toBe(true);
  });

  it("TCO do modelo de referência", () => {
    expect(tcoCents(100000, 20000, 5000, 3000)).toBe(88000);
  });
});
