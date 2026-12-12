import { db } from "@/lib/db";
import { overlaps } from "@/lib/fleet-math";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { reservationPatchSchema, reservationSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

const BLOCKING = ["requested", "approved"];

async function hasConflict(orgId: string, vehicleId: string, startAt: string, endAt: string, exceptId?: string): Promise<boolean> {
  const all = await db.listReservations(orgId);
  return all.some(
    (r) =>
      r.vehicleId === vehicleId &&
      r.id !== exceptId &&
      BLOCKING.includes(r.status) &&
      overlaps(Date.parse(startAt), Date.parse(endAt), Date.parse(r.startAt), Date.parse(r.endAt)),
  );
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "operacoes:manage");
    return apiResponse({ success: true, reservas: await db.listReservations(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "operacoes:manage");
    const body = await readJson(request, reservationSchema);
    if (Date.parse(body.endAt) <= Date.parse(body.startAt)) {
      throw new ApiError(422, "INVALID_RANGE", "Fim deve ser depois do início");
    }
    if (!(await db.getVeiculo(user.orgId, body.vehicleId))) {
      throw new ApiError(404, "VEHICLE_NOT_FOUND", "Veículo não encontrado");
    }
    if (await hasConflict(user.orgId, body.vehicleId, body.startAt, body.endAt)) {
      throw new ApiError(409, "RESERVATION_CONFLICT", "Veículo já reservado neste horário");
    }
    const record = await db.saveReservation({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: body.vehicleId,
      purpose: body.purpose,
      startAt: body.startAt,
      endAt: body.endAt,
      status: "requested",
    });
    return apiResponse({ success: true, reserva: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "operacoes:manage");
    const { id, status } = await readJson(request, reservationPatchSchema);
    const current = (await db.listReservations(user.orgId)).find((r) => r.id === id);
    if (!current) throw new ApiError(404, "NOT_FOUND", "Reserva não encontrada");
    if (status === "approved" && (await hasConflict(user.orgId, current.vehicleId, current.startAt, current.endAt, id))) {
      throw new ApiError(409, "RESERVATION_CONFLICT", "Conflito com outra reserva ativa");
    }
    const updated = await db.updateReservationStatus(user.orgId, id, status);
    return apiResponse({ success: true, reserva: updated });
  } catch (error) {
    return errorResponse(error);
  }
}
