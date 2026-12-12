import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { tripSchema } from "@/lib/schemas";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "operacoes:manage");
    return apiResponse({ success: true, viagens: await db.listTrips(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "operacoes:manage");
    const body = await readJson(request, tripSchema);
    if (!(await db.getVeiculo(user.orgId, body.vehicleId))) {
      return apiResponse({ success: false, error: "Veículo não encontrado" }, { status: 404 });
    }
    const record = await db.saveTrip({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: body.vehicleId,
      driverId: body.driverId,
      origin: body.origin,
      destination: body.destination,
      purpose: body.purpose,
      costCenter: body.costCenter,
      startedAt: body.startedAt,
      endedAt: null,
      kmStart: body.kmStart,
      kmEnd: null,
      status: "open",
    });
    return apiResponse({ success: true, viagem: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

const closeSchema = z.object({
  id: z.string().min(1),
  kmEnd: z.number().int().min(0),
  endedAt: z.string().datetime().optional(),
});

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "operacoes:manage");
    const { id, kmEnd, endedAt } = await readJson(request, closeSchema);
    const trip = (await db.listTrips(user.orgId)).find((t) => t.id === id);
    if (!trip) return apiResponse({ success: false, error: "Viagem não encontrada" }, { status: 404 });
    if (kmEnd < trip.kmStart) {
      return apiResponse({ success: false, code: "INVALID_KM", error: "Km final menor que o inicial" }, { status: 422 });
    }
    const updated = await db.closeTrip(user.orgId, id, kmEnd, endedAt ?? new Date().toISOString());
    return apiResponse({ success: true, viagem: updated, distanceKm: updated ? updated.kmEnd! - updated.kmStart : null });
  } catch (error) {
    return errorResponse(error);
  }
}
