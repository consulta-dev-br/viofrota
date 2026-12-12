import { handleWhatsappInbound } from "@/lib/whatsapp";
import { ApiError, apiResponse, errorResponse } from "@/lib/request-security";
import { hmacSha256, safeEqual } from "@/lib/security";
import { z } from "zod";

const inboundSchema = z.object({
  from: z.string().min(8).max(32),
  text: z.string().min(1).max(4000),
  messageId: z.string().min(1).max(200),
});

/**
 * Webhook de entrada (sandbox): assinatura `x-whatsapp-signature: v1=<hmac>`
 * sobre o corpo bruto com WHATSAPP_WEBHOOK_SECRET, dedup por messageId no
 * manipulador. Sem segredo configurado: em produção retorna 503 (fail-closed);
 * em desenvolvimento aceita sem assinatura para testes locais.
 */
export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const secret = process.env.WHATSAPP_WEBHOOK_SECRET;
    if (!secret && process.env.NODE_ENV === "production") {
      throw new ApiError(503, "WHATSAPP_NOT_CONFIGURED", "WHATSAPP_WEBHOOK_SECRET não configurado");
    }
    if (secret) {
      const signature = request.headers.get("x-whatsapp-signature") ?? "";
      const expected = `v1=${hmacSha256(secret, rawBody)}`;
      if (!safeEqual(signature, expected)) {
        throw new ApiError(401, "INVALID_SIGNATURE", "Assinatura do webhook inválida");
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new ApiError(400, "INVALID_JSON", "JSON inválido");
    }
    const body = inboundSchema.parse(parsed);
    const result = await handleWhatsappInbound(body);
    return apiResponse({ success: true, ...result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return apiResponse(
        { success: false, error: "Dados inválidos", code: "INVALID_INPUT" },
        { status: 400 },
      );
    }
    return errorResponse(error);
  }
}
