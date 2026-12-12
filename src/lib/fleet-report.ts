import { db } from "./db";
import { costPerKmCents } from "./fleet-math";
import { getExpiringItems, expirySummary } from "./expiry";
import { parseDate } from "./rules";

export interface FleetSummary {
  vehicles: number;
  drivers: number;
  fuelSpendCents: number;
  fuelLiters: number;
  distanceKm: number;
  costPerKmCents: number | null;
  openOccurrences: number;
  expiringDocuments: number;
  maintenanceDue: number;
  windowDays: number;
}

export async function getFleetSummary(orgId: string, withinDays = 30): Promise<FleetSummary> {
  const since = Date.now() - withinDays * 86_400_000;
  const vehicles = await db.listVeiculos(orgId);
  const drivers = await db.listMotoristas(orgId);
  const fuel = (await db.listFuelEntries(orgId)).filter(
    (f) => new Date(f.occurredAt).getTime() >= since,
  );
  const fuelSpendCents = fuel.reduce((s, f) => s + f.totalCents, 0);
  const fuelLiters = fuel.reduce((s, f) => s + f.liters, 0);

  let distanceKm = 0;
  const byVehicle = new Map<string, number[]>();
  for (const f of fuel) {
    const list = byVehicle.get(f.vehicleId) ?? [];
    list.push(f.odometerKm);
    byVehicle.set(f.vehicleId, list);
  }
  for (const kms of byVehicle.values()) {
    if (kms.length >= 2) distanceKm += Math.max(...kms) - Math.min(...kms);
  }

  const occurrences = await db.listOccurrences(orgId);
  const expiring = await getExpiringItems(orgId, 30);
  const plans = await db.listMaintenancePlans(orgId);
  let maintenanceDue = 0;
  for (const plan of plans) {
    const vehicle = vehicles.find((v) => v.id === plan.vehicleId);
    const kmDue = plan.intervalKm != null && (vehicle?.odometerKm ?? 0) - (plan.lastServiceKm ?? 0) >= plan.intervalKm;
    const lastService = plan.lastServiceAt ? parseDate(plan.lastServiceAt) : null;
    const deadline = lastService && plan.intervalDays != null
      ? new Date(lastService.getTime() + plan.intervalDays * 86_400_000)
      : null;
    const timeDue = deadline !== null && deadline.getTime() <= Date.now();
    if (kmDue || timeDue) maintenanceDue += 1;
  }

  return {
    vehicles: vehicles.length,
    drivers: drivers.length,
    fuelSpendCents,
    fuelLiters: Math.round(fuelLiters * 1000) / 1000,
    distanceKm,
    costPerKmCents: costPerKmCents(fuelSpendCents, distanceKm),
    openOccurrences: occurrences.filter((o) => o.status !== "resolved" && o.status !== "discarded").length,
    expiringDocuments: expirySummary(expiring).overdue + expirySummary(expiring).critical + expirySummary(expiring).warning,
    maintenanceDue,
    windowDays: withinDays,
  };
}
