import { db } from "@/lib/db";
import { decodePayload, VioClientError } from "@/lib/vio-client";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { decodeSchema } from "@/lib/schemas";
import { requireUser } from "@/lib/require-user";
import { sha256 } from "@/lib/security";

/**
 * Endpoint de demonstração do contrato da API Consulta.dev.br:
 * recebe payload_base64, decodifica e devolve JSON com campos + metadados.
 * Útil para ensinar a integração sem duplicar a chamada no cliente.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const { payload_base64, include_photo_base64 } = await readJson(request, decodeSchema);

    const rate = db.consumeRateLimits([
      { key: db.rateKey("decode-user", user.id), limit: 30, windowMs: 60_000 },
    ]);
    if (!rate.allowed) {
      return apiResponse(
        { success: false, error: "Limite de decodificações atingido. Aguarde.", code: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": String(rate.resetSeconds) } },
      );
    }

    const result = await decodePayload(payload_base64, include_photo_base64);

    if (result.success) {
      db.consumeRateLimits([{ key: db.rateKey("decode-success-user", user.id), limit: 60, windowMs: 60_000 }]);
    }

    return apiResponse(
      { ...result, payload_hash: sha256(payload_base64).slice(0, 32) },
      { status: result.success ? 200 : 400 },
    );
  } catch (error) {
    if (error instanceof VioClientError) {
      return apiResponse({ success: false, error: error.message, code: error.code }, { status: 502 });
    }
    return errorResponse(error);
  }
}
