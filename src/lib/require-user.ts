import { getCurrentUser } from "@/lib/auth";
import { ApiError, assertSameOrigin } from "@/lib/request-security";

/** Exige sessão autenticada; em mutações com cookie, confere a origem (anti-CSRF). */
export async function requireUser(request?: Request) {
  if (request && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    assertSameOrigin(request);
  }
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Faça login para continuar");
  return user;
}
