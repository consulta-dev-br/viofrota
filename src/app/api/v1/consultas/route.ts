import { db } from "@/lib/db";
import { apiResponse, errorResponse } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

/** Histórico completo de consultas (auditoria) do usuário logado. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "consultas:read");
    const raw = Number(new URL(request.url).searchParams.get("limit") || 50);
    const limit = Number.isInteger(raw) && raw > 0 ? Math.min(raw, 200) : 50;
    return apiResponse({ success: true, consultas: await db.listConsultas(user.orgId, limit) });
  } catch (error) {
    return errorResponse(error);
  }
}
