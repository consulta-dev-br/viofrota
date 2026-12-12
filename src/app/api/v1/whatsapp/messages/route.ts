import { db } from "@/lib/db";
import { apiResponse, errorResponse } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    return apiResponse({ success: true, mensagens: await db.listWhatsappMessages(user.orgId, 50) });
  } catch (error) {
    return errorResponse(error);
  }
}
