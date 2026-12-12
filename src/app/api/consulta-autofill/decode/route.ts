import { autofillProxyResponse, forwardAutofill } from "@/lib/autofill-bridge";
import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";
import { z } from "zod";

const decodeSchema = z.object({
  protocol_version: z.literal(1),
  session_token: z.string().trim().min(32).max(4_096),
  payload_base64: z.string().min(16).max(1_000_000),
  include_photo: z.boolean(),
}).strict();

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:write");
    const body = await readJson(request, decodeSchema, 1_000_000);

    const rate = await db.consumeRateLimits([
      { key: db.rateKey("autofill-decode", user.id), limit: 20, windowMs: 60_000 },
    ]);
    if (!rate.allowed) {
      return apiResponse({ success: false, error: "Muitas leituras Autofill. Aguarde.", code: "RATE_LIMITED" }, { status: 429 });
    }

    const upstream = await forwardAutofill("decode", body);
    return autofillProxyResponse(upstream);
  } catch (error) {
    return errorResponse(error);
  }
}
