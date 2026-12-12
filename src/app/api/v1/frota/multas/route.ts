import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { violationSchema } from "@/lib/schemas";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "multas:manage");
    return apiResponse({ success: true, multas: await db.listViolations(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "multas:manage");
    const body = await readJson(request, violationSchema);
    if (!(await db.getVeiculo(user.orgId, body.vehicleId))) {
      return apiResponse({ success: false, error: "Veículo não encontrado" }, { status: 404 });
    }
    const record = await db.saveViolation({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: body.vehicleId,
      driverId: body.driverId,
      authority: body.authority,
      occurredAt: body.occurredAt,
      location: body.location,
      amountCents: body.amountCents,
      deadlineIndication: body.deadlineIndication,
      deadlineAppeal: body.deadlineAppeal,
      deadlinePayment: body.deadlinePayment,
      status: "open",
      externalId: body.externalId,
    });
    return apiResponse({ success: true, multa: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["open", "indicated", "appealed", "paid", "cancelled"]),
});

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "multas:manage");
    const { id, status } = await readJson(request, patchSchema);
    const updated = await db.updateViolationStatus(user.orgId, id, status);
    return apiResponse({ success: !!updated, multa: updated ?? null }, { status: updated ? 200 : 404 });
  } catch (error) {
    return errorResponse(error);
  }
}
