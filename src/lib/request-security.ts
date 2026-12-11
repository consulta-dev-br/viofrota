import { NextResponse } from "next/server";
import type { ZodType } from "zod";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function readJson<T>(request: Request, schema: ZodType<T>, maxBytes = 64_000): Promise<T> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type deve ser application/json");
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.byteLength;
      if (receivedBytes > maxBytes) {
        await reader.cancel();
        throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Corpo da requisição acima do limite permitido");
      }
      chunks.push(value);
    }
  }
  const body = Buffer.concat(chunks).toString("utf8");

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "JSON inválido");
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    const details = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new ApiError(400, "INVALID_INPUT", `Dados inválidos: ${details}`);
  }
  return result.data;
}

export function getClientIp(request: Request): string {
  const parsed = Number.parseInt(process.env.TRUSTED_PROXY_HOPS || "0", 10);
  const trustedHops = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  // Sem proxy confiável explicitamente configurado, NÃO confiamos em
  // X-Forwarded-For/x-real-ip (podem ser forjados pelo cliente).
  if (trustedHops > 0) {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
      const index = parts.length - 1 - trustedHops;
      if (index >= 0 && parts[index]) return parts[index];
    }
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }
  return "127.0.0.1";
}

/** Defesa em profundidade contra CSRF em rotas autenticadas que usam cookie. */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return; // clientes não-navegador (sem cookie de navegador) não são o alvo de CSRF
  let host = request.headers.get("host");
  if (!host) {
    try { host = new URL(request.url).host; } catch { host = null; }
  }
  if (!host) throw new ApiError(403, "ORIGIN_FORBIDDEN", "Origem da requisição não permitida");
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, "ORIGIN_FORBIDDEN", "Origem da requisição não permitida");
  }
  if (originHost !== host) {
    throw new ApiError(403, "ORIGIN_FORBIDDEN", "Origem da requisição não permitida");
  }
}

export function apiResponse(data: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, {
    headers: { "Cache-Control": "no-store" },
    ...init,
  });
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return apiResponse({ success: false, error: error.message, code: error.code }, { status: error.status });
  }
  console.error("[api] erro inesperado", error instanceof Error ? error.message : "erro desconhecido");
  return apiResponse({ success: false, error: "Erro interno", code: "INTERNAL_ERROR" }, { status: 500 });
}
