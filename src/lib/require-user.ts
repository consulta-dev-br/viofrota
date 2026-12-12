import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ApiError, assertSameOrigin } from "@/lib/request-security";
import { sha256 } from "@/lib/security";
import type { OrgRole } from "@/lib/db";

export interface ActorContext {
  /** Usuário (sessão) ou `api:<keyId>` (chave de API). */
  id: string;
  email?: string;
  orgId: string;
  role: OrgRole | "api";
  via: "session" | "api-key";
  scopes: string[];
}

export const ALL_SCOPES = ["*"] as const;

function hasScope(ctx: ActorContext, scope: string): boolean {
  return ctx.scopes.includes("*") || ctx.scopes.includes(scope);
}

export function assertScope(ctx: ActorContext, scope: string): void {
  if (!hasScope(ctx, scope)) {
    throw new ApiError(403, "FORBIDDEN_SCOPE", `Esta chave não tem o escopo ${scope}`);
  }
}

export function assertAnyScope(ctx: ActorContext, scopes: string[]): void {
  if (!scopes.some((s) => hasScope(ctx, s))) {
    throw new ApiError(403, "FORBIDDEN_SCOPE", `Esta chave precisa de um dos escopos: ${scopes.join(", ")}`);
  }
}

/** Papel mínimo para mutações dentro da organização (viewer é somente leitura). */
export function assertCanWrite(ctx: ActorContext): void {
  if (ctx.role === "viewer") {
    throw new ApiError(403, "FORBIDDEN_ROLE", "Papel visualizador não pode alterar dados");
  }
}

export function assertAdmin(ctx: ActorContext): void {
  if (ctx.via === "api-key" || ctx.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN_ROLE", "Apenas administradores da organização");
  }
}

/**
 * Resolve o ator da requisição:
 *  - header X-API-Key/Bearer presente → autenticação por chave (escopos);
 *  - senão → cookie de sessão (usuário + organização ativa + papel).
 * Em mutações, confere Origin (anti-CSRF) quando há cookie.
 */
export async function requireUser(
  request?: Request,
  opts?: { sessionOnly?: boolean },
): Promise<ActorContext> {
  const presentedKey =
    request?.headers.get("x-api-key")?.trim() ||
    request?.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();

  if (presentedKey) {
    if (opts?.sessionOnly) {
      throw new ApiError(403, "SESSION_ONLY", "Esta operação exige sessão (não aceite chave de API)");
    }
    const key = await db.getApiKeyByHash(sha256(presentedKey));
    if (!key || !key.active || (key.expiresAt && new Date(key.expiresAt).getTime() < Date.now())) {
      throw new ApiError(401, "INVALID_API_KEY", "API key inválida, revogada ou expirada");
    }
    await db.touchApiKey(key.id);
    return {
      id: `api:${key.id}`,
      orgId: key.orgId,
      role: "api",
      via: "api-key",
      scopes: key.scopes,
    };
  }

  if (request && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    assertSameOrigin(request);
  }
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Faça login para continuar");
  return {
    id: user.id,
    email: user.email,
    orgId: user.orgId,
    role: user.role,
    via: "session",
    scopes: [...ALL_SCOPES],
  };
}
