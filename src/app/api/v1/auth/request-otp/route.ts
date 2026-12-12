import { db } from "@/lib/db";
import { generateOtp } from "@/lib/security";
import { sendOtpEmail } from "@/lib/mail";
import { ApiError, apiResponse, errorResponse, getClientIp, readJson } from "@/lib/request-security";
import { requestOtpSchema } from "@/lib/schemas";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

export async function POST(request: Request) {
  try {
    const { email } = await readJson(request, requestOtpSchema);
    const ip = getClientIp(request);
    const ipKey = db.rateKey("otp-request-ip", ip);
    const emailKey = db.rateKey("otp-request-email", email);

    const rateLimit = await db.consumeRateLimits([
      { key: ipKey, limit: 5, windowMs: FIFTEEN_MINUTES },
      { key: emailKey, limit: 3, windowMs: FIFTEEN_MINUTES },
    ]);
    if (!rateLimit.allowed) {
      return apiResponse(
        { success: false, error: "Muitas solicitações. Aguarde antes de tentar novamente.", code: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": String(rateLimit.resetSeconds) } },
      );
    }

    const code = generateOtp();
    await db.saveOtp(email, code);
    try {
      await sendOtpEmail(email, code);
    } catch (error) {
      await db.deleteOtp(email);
      console.error("[auth] falha ao entregar OTP:", error instanceof Error ? error.message : "erro desconhecido");
      throw new ApiError(503, "EMAIL_UNAVAILABLE", "Serviço de e-mail temporariamente indisponível");
    }

    return apiResponse({ success: true, message: "Se o e-mail estiver apto, o código será enviado." });
  } catch (error) {
    return errorResponse(error);
  }
}
