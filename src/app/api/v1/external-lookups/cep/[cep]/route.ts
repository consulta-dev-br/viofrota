import { db } from "@/lib/db";
import { lookupCep, ExternalLookupError } from "@/lib/external-lookups";
import { apiResponse, errorResponse, getClientIp } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request, ctx: { params: Promise<{ cep: string }> }) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    const rate = await db.consumeRateLimits([
      { key: await db.rateKey("cep-user", user.id), limit: 30, windowMs: 60_000 },
      { key: await db.rateKey("cep-ip", getClientIp(request)), limit: 60, windowMs: 60_000 },
    ]);
    if (!rate.allowed) {
      return apiResponse(
        { success: false, error: "Muitas consultas. Aguarde.", code: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": String(rate.resetSeconds) } },
      );
    }
    const { cep } = await ctx.params;
    const result = await lookupCep(cep);
    return apiResponse({ success: true, endereco: result });
  } catch (error) {
    if (error instanceof ExternalLookupError) {
      return apiResponse({ success: false, error: error.message, code: error.code }, { status: error.status });
    }
    return errorResponse(error);
  }
}
