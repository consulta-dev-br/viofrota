import crypto from "node:crypto";

export function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString("hex")}`;
}

export function randomToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hmacSha256(secret: string, value: string): string {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}

/** Comparação em tempo constante para valores de tamanho fixo. */
export function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return crypto.timingSafeEqual(bufferA, bufferB);
}

export function generateOtp(): string {
  return crypto.randomInt(100_000, 1_000_000).toString();
}

function otpSecret(): string {
  const secret = process.env.OTP_HASH_SECRET || process.env.SESSION_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("OTP_HASH_SECRET (ou SESSION_SECRET) é obrigatório em produção");
  }
  return "viofrota-dev-secret";
}

export function hashOtp(code: string): string {
  return hmacSha256(otpSecret(), `otp:${code}`);
}
