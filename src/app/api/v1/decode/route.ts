import { db } from "@/lib/db";
import { decodePayload, VioClientError } from "@/lib/vio-client";
import { toStringFields } from "@/lib/audit";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { decodeSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser, type ActorContext } from "@/lib/require-user";
import { sha256 } from "@/lib/security";
import { savePhoto } from "@/lib/photos";
import { dispatchWebhooksForUser } from "@/lib/webhook";

/**
 * Endpoint de demonstração do contrato da API Consulta.dev.br:
 * recebe payload_base64, decodifica e devolve JSON com campos + metadados.
 * Útil para ensinar a integração sem duplicar a chamada no cliente.
 */
export async function POST(request: Request) {
  let user: ActorContext | null = null;
  let payloadHash = "";
  try {
    user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "decode");
    const { payload_base64, include_photo_base64 } = await readJson(request, decodeSchema);
    payloadHash = sha256(payload_base64).slice(0, 32);

    const rate = await db.consumeRateLimits([
      { key: db.rateKey("decode-user", user.id), limit: 30, windowMs: 60_000 },
    ]);
    if (!rate.allowed) {
      return apiResponse(
        { success: false, error: "Limite de decodificações atingido. Aguarde.", code: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": String(rate.resetSeconds) } },
      );
    }

    const result = await decodePayload(payload_base64, include_photo_base64);
    const photoFile = result.success && result.photo_base64 ? savePhoto(user.orgId, payloadHash, result.photo_base64) : undefined;

    await db.saveConsulta({
      orgId: user.orgId,
      userId: user.id,
      fluxo: "decode",
      sucesso: result.success,
      erro: result.success ? undefined : result.error,
      templateName: result.metadata?.template_name,
      campos: result.success ? toStringFields(result.data || {}) : {},
      payloadHash,
      photoFile,
    });
    if (result.success) {
      void dispatchWebhooksForUser(user.orgId, user.id, "document.decoded", {
        fluxo: "decode",
        template_name: result.metadata?.template_name,
        campos: toStringFields(result.data || {}),
        has_photo: Boolean(photoFile),
        photo_base64: result.photo_base64 || undefined,
      }).catch(() => undefined);
    }

    return apiResponse(
      { ...result, payload_hash: payloadHash, photo_file: photoFile || null },
      { status: result.success ? 200 : 400 },
    );
  } catch (error) {
    if (error instanceof VioClientError && user) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "decode",
        sucesso: false,
        erro: error.message,
        campos: {},
        payloadHash,
      });
      return apiResponse({ success: false, error: error.message, code: error.code }, { status: 502 });
    }
    return errorResponse(error);
  }
}
