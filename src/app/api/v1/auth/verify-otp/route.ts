import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { apiResponse, errorResponse, getClientIp, readJson } from "@/lib/request-security";
import { verifyOtpSchema } from "@/lib/schemas";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_DAY = 24 * 60 * 60 * 1000;

export async function POST(request: Request) {
  try {
    const { email, code } = await readJson(request, verifyOtpSchema);
    const ip = getClientIp(request);
    const ipKey = db.rateKey("otp-verify-ip", ip);
    const emailKey = db.rateKey("otp-verify-email", email);

    const rateLimit = await db.consumeRateLimits([
      { key: ipKey, limit: 10, windowMs: FIFTEEN_MINUTES },
      { key: emailKey, limit: 5, windowMs: FIFTEEN_MINUTES },
    ]);
    if (!rateLimit.allowed) {
      return apiResponse(
        { success: false, error: "Muitas tentativas. Solicite um novo código mais tarde.", code: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": String(rateLimit.resetSeconds) } },
      );
    }

    const verification = await db.verifyOtp(email, code);
    if (verification !== "valid") {
      return apiResponse(
        {
          success: false,
          error: "Código inválido ou expirado",
          code: verification === "locked" ? "OTP_LOCKED" : "OTP_INVALID",
        },
        { status: 400 },
      );
    }

    let user = await db.getUserByEmail(email);
    if (!user) {
      const creationLimit = await db.consumeRateLimits([
        { key: db.rateKey("account-create-ip", ip), limit: 5, windowMs: ONE_DAY },
      ]);
      if (!creationLimit.allowed) {
        return apiResponse(
          { success: false, error: "Limite de criação de contas atingido para esta origem.", code: "ACCOUNT_CREATION_LIMIT" },
          { status: 429, headers: { "Retry-After": String(creationLimit.resetSeconds) } },
        );
      }
      user = await db.createUser(email);
    }

    await db.revokeAllSessions(user.id);
    await createSession(user.id);

    return apiResponse({ success: true, user: { id: user.id, email: user.email }, message: "Login realizado com sucesso" });
  } catch (error) {
    return errorResponse(error);
  }
}
