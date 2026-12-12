import { db } from "@/lib/db";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { tireMovementSchema, tireSchema } from "@/lib/schemas";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "pneus:manage");
    return apiResponse({
      success: true,
      pneus: await db.listTires(user.orgId),
      movimentos: await db.listTireMovements(user.orgId),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "pneus:manage");
    const body = await readJson(request, tireSchema);
    if (body.vehicleId && !(await db.getVeiculo(user.orgId, body.vehicleId))) {
      throw new ApiError(404, "VEHICLE_NOT_FOUND", "Veículo não encontrado");
    }
    const record = await db.saveTire({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: body.vehicleId,
      serial: body.serial,
      brand: body.brand,
      size: body.size,
      position: body.position,
      status: body.status,
      mountedAtKm: body.mountedAtKm ?? null,
      treadDepthMm: body.treadDepthMm ?? null,
      pressurePsi: body.pressurePsi ?? null,
      recapCount: body.recapCount ?? 0,
      costCents: body.costCents ?? null,
    });
    return apiResponse({ success: true, pneu: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["mounted", "spare", "workshop", "scrapped"]).optional(),
  treadDepthMm: z.number().min(0).max(30).nullable().optional(),
  pressurePsi: z.number().min(0).max(300).nullable().optional(),
});

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "pneus:manage");
    const { id, ...patch } = await readJson(request, patchSchema);
    const updated = await db.updateTire(user.orgId, id, patch);
    return apiResponse({ success: !!updated, pneu: updated ?? null }, { status: updated ? 200 : 404 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "pneus:manage");
    const body = await readJson(request, tireMovementSchema);
    const tire = (await db.listTires(user.orgId)).find((t) => t.id === body.tireId);
    if (!tire) throw new ApiError(404, "NOT_FOUND", "Pneu não encontrado");
    const record = await db.saveTireMovement({
      orgId: user.orgId,
      userId: user.id,
      tireId: body.tireId,
      vehicleId: body.vehicleId,
      type: body.type,
      odometerKm: body.odometerKm ?? null,
      treadDepthMm: body.treadDepthMm ?? null,
      pressurePsi: body.pressurePsi ?? null,
      reason: body.reason,
      occurredAt: body.occurredAt ?? new Date().toISOString(),
    });
    const patch: Record<string, unknown> = {};
    if (body.type === "mount") { patch.status = "mounted"; patch.vehicleId = body.vehicleId ?? tire.vehicleId; patch.mountedAtKm = body.odometerKm ?? patch.mountedAtKm; }
    if (body.type === "unmount") patch.status = "spare";
    if (body.type === "scrap") patch.status = "scrapped";
    if (body.type === "recap") patch.recapCount = tire.recapCount + 1;
    if (body.treadDepthMm != null) patch.treadDepthMm = body.treadDepthMm;
    if (body.pressurePsi != null) patch.pressurePsi = body.pressurePsi;
    if (Object.keys(patch).length) {
      await db.updateTire(user.orgId, tire.id, patch as never);
    }
    return apiResponse({ success: true, movimento: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
