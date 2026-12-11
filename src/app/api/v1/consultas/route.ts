import { db } from "@/lib/db";
import { apiResponse, errorResponse } from "@/lib/request-security";
import { requireUser } from "@/lib/require-user";

/** Histórico completo de consultas (auditoria) do usuário logado. */
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const limit = Number(new URL(request.url).searchParams.get("limit") || 50);
    return apiResponse({ success: true, consultas: db.listConsultas(user.id, limit) });
  } catch (error) {
    return errorResponse(error);
  }
}
