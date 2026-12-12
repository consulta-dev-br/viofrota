import { autofillBridgeConfig, autofillProxyResponse, forwardAutofill } from "@/lib/autofill-bridge";
import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";
import { z } from "zod";

const sessionSchema = z.object({
  protocol_version: z.literal(1),
  document_type: z.enum(["auto", "cnh-e", "crlv-e", "cin", "other"]).default("auto"),
}).strict();

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:write");
    const body = await readJson(request, sessionSchema, 4_096);

    const rate = await db.consumeRateLimits([
      { key: db.rateKey("autofill-session", user.id), limit: 20, windowMs: 60_000 },
    ]);
    if (!rate.allowed) {
      return apiResponse({ success: false, error: "Muitas sessões Autofill. Aguarde.", code: "RATE_LIMITED" }, { status: 429 });
    }

    const config = autofillBridgeConfig();
    const upstream = await forwardAutofill("sessions", { ...body, partner_origin: config.partnerOrigin });
    return autofillProxyResponse(upstream);
  } catch (error) {
    return errorResponse(error);
  }
}
