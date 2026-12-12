import { autofillProxyResponse, forwardAutofill } from "@/lib/autofill-bridge";
import { errorResponse, readJson } from "@/lib/request-security";
import { requireUser } from "@/lib/require-user";
import { z } from "zod";

const metricsSchema = z.object({
  protocol_version: z.literal(1),
  session_token: z.string().trim().min(32).max(4_096),
  event: z.enum(["opened", "camera_requested", "camera_granted", "camera_denied", "qr_found", "decoded", "confirmed", "filled", "closed", "error"]),
}).strict();

export async function POST(request: Request) {
  try {
    await requireUser(request);
    const body = await readJson(request, metricsSchema, 4_096);
    const upstream = await forwardAutofill("metrics", body);
    return autofillProxyResponse(upstream);
  } catch (error) {
    return errorResponse(error);
  }
}
