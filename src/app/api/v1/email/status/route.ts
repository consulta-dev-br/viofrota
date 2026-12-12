import { getEmailProviderStatus } from "@/lib/mail";
import { apiResponse, errorResponse } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

/** Diagnóstico do provedor de e-mail (sem segredos): Hyvor Relay × SMTP × dev-log. */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    return apiResponse({ success: true, email: getEmailProviderStatus() });
  } catch (error) {
    return errorResponse(error);
  }
}
