/**
 * Cliente da API Consulta.dev.br (VIO).
 * A chave da API fica SOMENTE no servidor — nunca no navegador.
 * Contrato: POST {VIO_API_URL}/api/v1/decode/payload
 *   headers: X-API-Key, Content-Type: application/json
 *   body:    { payload_base64, include_photo_base64 }
 *   200:     { success, data, metadata: { template_id, template_name, ... }, photo_base64? }
 */

export interface VioDecodeMetadata {
  template_id?: string;
  template_name?: string;
  template_owner?: string;
  photo_info?: Record<string, unknown>;
}

export interface VioDecodeResult {
  success: boolean;
  error?: string;
  data?: Record<string, unknown>;
  metadata?: VioDecodeMetadata;
  photo_base64?: string | null;
}

export class VioClientError extends Error {
  constructor(
    public readonly code:
      | "NOT_CONFIGURED"
      | "UPSTREAM_UNAVAILABLE"
      | "UPSTREAM_ERROR"
      | "RESPONSE_TOO_LARGE",
    message: string,
  ) {
    super(message);
  }
}

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

async function readLimitedBody(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new VioClientError("RESPONSE_TOO_LARGE", "Resposta do motor excede o limite");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function decodePayload(
  payloadBase64: string,
  includePhoto = false,
): Promise<VioDecodeResult> {
  const baseUrl = process.env.VIO_API_URL || "https://consulta.dev.br";
  const apiKey = process.env.VIO_API_KEY;
  if (!apiKey) {
    throw new VioClientError("NOT_CONFIGURED", "VIO_API_KEY não configurada (veja .env.example)");
  }

  let response: Response;
  try {
    response = await fetch(new URL("/api/v1/decode/payload", baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify({ payload_base64: payloadBase64, include_photo_base64: includePhoto }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new VioClientError("UPSTREAM_UNAVAILABLE", "API de decodificação temporariamente indisponível");
  }

  const text = await readLimitedBody(response);
  if (!response.ok) {
    throw new VioClientError("UPSTREAM_ERROR", "Falha ao decodificar o documento");
  }

  try {
    const result = JSON.parse(text) as VioDecodeResult;
    return result && typeof result.success === "boolean"
      ? result
      : { success: false, error: "Resposta inválida do motor" };
  } catch {
    return { success: false, error: "Resposta inválida do motor" };
  }
}
