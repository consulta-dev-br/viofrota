import { getCurrentUser } from "@/lib/auth";
import { ApiError } from "@/lib/request-security";

/** Exige sessão autenticada; retorna o usuário ou lança 401. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Faça login para continuar");
  return user;
}
