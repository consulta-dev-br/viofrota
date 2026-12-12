import { getFleetSummary } from "@/lib/fleet-report";
import { apiResponse, errorResponse } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    const raw = Number(new URL(request.url).searchParams.get("dias") || 30);
    const days = Number.isInteger(raw) && raw > 0 ? Math.min(raw, 365) : 30;
    return apiResponse({ success: true, summary: await getFleetSummary(user.orgId, days) });
  } catch (error) {
    return errorResponse(error);
  }
}
