import { ApiError } from "./request-security";

/**
 * Ponte do parceiro (viofrota) para o Consulta Autofill — mesmo padrão do
 * first-party do consulta.dev.br: a chave vive só no servidor do viofrota;
 * o browser fala apenas com /api/consulta-autofill/*.
 */

export interface AutofillBridgeConfig {
  apiKey: string;
  projectId: string;
  partnerOrigin: string;
  apiBaseUrl: string;
}

export function autofillBridgeConfig(): AutofillBridgeConfig {
  const apiKey = process.env.AUTOFILL_API_KEY?.trim() || process.env.VIO_API_KEY?.trim() || "";
  const projectId = process.env.AUTOFILL_PROJECT_ID?.trim() || "";
  if (!apiKey || !projectId) {
    throw new ApiError(503, "AUTOFILL_NOT_CONFIGURED", "Autofill não configurado no servidor (AUTOFILL_API_KEY/AUTOFILL_PROJECT_ID).");
  }
  return {
    apiKey,
    projectId,
    partnerOrigin: process.env.AUTOFILL_PARTNER_ORIGIN?.trim() || "https://localhost:3000",
    apiBaseUrl: (process.env.VIO_API_URL || "https://consulta.dev.br").replace(/\/+$/, ""),
  };
}

export async function forwardAutofill(
  action: "sessions" | "decode" | "metrics",
  body: unknown,
): Promise<Response> {
  const config = autofillBridgeConfig();
  try {
    return await fetch(`${config.apiBaseUrl}/api/v1/autofill/${action}`, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": config.apiKey,
        "X-Consulta-Product": "autofill",
        "X-Consulta-Project-ID": config.projectId,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(503, "UPSTREAM_UNAVAILABLE", "O serviço Consulta Autofill está temporariamente indisponível.");
  }
}

/** Repassa só headers operacionais da resposta upstream (sem vazar internos). */
export function autofillProxyResponse(upstream: Response): Response {
  const headers = new Headers({ "Cache-Control": "no-store" });
  const requestId = upstream.headers.get("x-request-id");
  if (requestId) headers.set("x-request-id", requestId);
  const remaining = upstream.headers.get("x-ratelimit-remaining");
  if (remaining) headers.set("x-ratelimit-remaining", remaining);
  return new Response(upstream.body, { status: upstream.status, headers });
}
