import { db } from "@/lib/db";
import { lookupCnpj, ExternalLookupError } from "@/lib/external-lookups";
import { apiResponse, errorResponse, getClientIp } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request, ctx: { params: Promise<{ cnpj: string }> }) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    const rate = await db.consumeRateLimits([
      { key: await db.rateKey("cnpj-user", user.id), limit: 20, windowMs: 60_000 },
      { key: await db.rateKey("cnpj-ip", getClientIp(request)), limit: 40, windowMs: 60_000 },
    ]);
    if (!rate.allowed) {
      return apiResponse(
        { success: false, error: "Muitas consultas. Aguarde.", code: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": String(rate.resetSeconds) } },
      );
    }
    const { cnpj } = await ctx.params;
    const result = await lookupCnpj(cnpj);
    return apiResponse({ success: true, empresa: result });
  } catch (error) {
    if (error instanceof ExternalLookupError) {
      return apiResponse({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    return errorResponse(error);
  }
}
