import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { fleetDocumentSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    return apiResponse({ success: true, documentos: await db.listFleetDocuments(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "frota:write");
    const body = await readJson(request, fleetDocumentSchema);
    const record = await db.saveFleetDocument({ orgId: user.orgId, userId: user.id, ...body });
    return apiResponse({ success: true, documento: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "frota:write");
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return apiResponse({ success: false, error: "Informe o id" }, { status: 400 });
    const removed = await db.deleteFleetDocument(user.orgId, id);
    return apiResponse({ success: removed, message: removed ? "Removido" : "Não encontrado" });
  } catch (error) {
    return errorResponse(error);
  }
}
