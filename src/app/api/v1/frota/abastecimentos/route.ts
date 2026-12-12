import { db } from "@/lib/db";
import { overTank, priceCentsPerLiter } from "@/lib/fleet-math";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { fuelEntrySchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    const vehicleId = new URL(request.url).searchParams.get("vehicleId") || undefined;
    return apiResponse({ success: true, abastecimentos: await db.listFuelEntries(user.orgId, vehicleId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "frota:write");
    const body = await readJson(request, fuelEntrySchema);

    const vehicle = await db.getVeiculo(user.orgId, body.vehicleId);
    if (!vehicle) throw new ApiError(404, "VEHICLE_NOT_FOUND", "Veículo não encontrado nesta organização");

    if (body.externalId) {
      const existing = await db.findFuelEntryByExternalId(user.orgId, body.externalId);
      if (existing) {
        return apiResponse({ success: true, abastecimento: existing, idempotent: true });
      }
    }

    const record = await db.saveFuelEntry({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: body.vehicleId,
      driverId: body.driverId,
      station: body.station,
      fuelType: body.fuelType ?? vehicle.fuelType ?? "combustível",
      liters: body.liters,
      totalCents: body.totalCents,
      fullTank: body.fullTank,
      odometerKm: body.odometerKm,
      occurredAt: body.occurredAt ?? new Date().toISOString(),
      externalId: body.externalId,
      hasReceipt: body.hasReceipt ?? false,
      feeCents: body.feeCents ?? 0,
      receiptTotalCents: body.receiptTotalCents ?? null,
      source: "manual",
    });

    if (body.odometerKm > (vehicle.odometerKm ?? 0)) {
      await db.updateVeiculo(user.orgId, vehicle.id, { odometerKm: body.odometerKm });
    }

    return apiResponse(
      {
        success: true,
        abastecimento: record,
        priceCentsPerLiter: priceCentsPerLiter(body.totalCents, body.liters),
        overTank: overTank(body.liters, vehicle.tankCapacityL ?? null) === "matched",
      },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
