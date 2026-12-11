import { db } from "@/lib/db";
import { apiResponse, errorResponse } from "@/lib/request-security";
import { requireUser } from "@/lib/require-user";

/** Histórico completo de consultas (auditoria) do usuário logado. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const raw = Number(new URL(request.url).searchParams.get("limit") || 50);
    const limit = Number.isInteger(raw) && raw > 0 ? Math.min(raw, 200) : 50;
    return apiResponse({ success: true, consultas: db.listConsultas(user.id, limit) });
  } catch (error) {
    return errorResponse(error);
  }
}
