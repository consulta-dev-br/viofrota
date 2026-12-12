import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { incidentSchema } from "@/lib/schemas";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "multas:manage");
    return apiResponse({ success: true, sinistros: await db.listIncidents(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "multas:manage");
    const body = await readJson(request, incidentSchema);
    if (!(await db.getVeiculo(user.orgId, body.vehicleId))) {
      return apiResponse({ success: false, error: "Veículo não encontrado" }, { status: 404 });
    }
    const record = await db.saveIncident({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: body.vehicleId,
      occurredAt: body.occurredAt,
      description: body.description,
      kind: body.kind,
      status: "open",
      insurer: body.insurer,
      franchiseCents: body.franchiseCents ?? null,
      unavailableUntil: body.unavailableUntil,
    });
    return apiResponse({ success: true, sinistro: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["open", "with_insurer", "repairing", "closed"]),
});

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "multas:manage");
    const { id, status } = await readJson(request, patchSchema);
    const updated = await db.updateIncidentStatus(user.orgId, id, status);
    return apiResponse({ success: !!updated, sinistro: updated ?? null }, { status: updated ? 200 : 404 });
  } catch (error) {
    return errorResponse(error);
  }
}
