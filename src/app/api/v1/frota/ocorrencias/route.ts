import { db } from "@/lib/db";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { occurrencePatchSchema, occurrenceSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

const TRANSITIONS: Record<string, string[]> = {
  open: ["in_progress", "discarded"],
  in_progress: ["waiting_evidence", "resolved", "discarded"],
  waiting_evidence: ["in_progress", "resolved"],
  resolved: ["reopened"],
  reopened: ["in_progress", "waiting_evidence", "resolved"],
  discarded: [],
};

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "ocorrencias:manage");
    return apiResponse({ success: true, ocorrencias: await db.listOccurrences(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "ocorrencias:manage");
    const body = await readJson(request, occurrenceSchema);
    const record = await db.saveOccurrence({
      orgId: user.orgId,
      userId: user.id,
      title: body.title,
      description: body.description,
      category: body.category,
      severity: body.severity,
      status: "open",
      vehicleId: body.vehicleId,
      assigneeUserId: body.assigneeUserId,
      dueAt: body.dueAt,
    });
    return apiResponse({ success: true, ocorrencia: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "ocorrencias:manage");
    const body = await readJson(request, occurrencePatchSchema);
    const current = (await db.listOccurrences(user.orgId)).find((o) => o.id === body.id);
    if (!current) throw new ApiError(404, "NOT_FOUND", "Ocorrência não encontrada");

    if (body.status && body.status !== current.status) {
      if (!(TRANSITIONS[current.status] ?? []).includes(body.status)) {
        throw new ApiError(422, "INVALID_TRANSITION", `Transição ${current.status} → ${body.status} não permitida`);
      }
      if (body.status === "resolved" && !(body.evidence?.trim() || current.evidence)) {
        throw new ApiError(422, "EVIDENCE_REQUIRED", "Resolver exige evidência/justificativa");
      }
    }

    const updated = await db.updateOccurrence(user.orgId, body.id, {
      status: body.status,
      assigneeUserId: body.assigneeUserId,
      dueAt: body.dueAt,
      evidence: body.evidence,
      severity: body.severity,
    });
    return apiResponse({ success: true, ocorrencia: updated });
  } catch (error) {
    return errorResponse(error);
  }
}
