import { apiResponse, errorResponse } from "@/lib/request-security";
import { assertAnyScope, requireUser } from "@/lib/require-user";
import { readPhoto } from "@/lib/photos";

/**
 * Serve a foto do documento. O arquivo só é servido se o prefixo do nome
 * pertencer ao usuário logado (validação feita em readPhoto).
 */
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertAnyScope(user, ["consultas:read", "motoristas:read", "checkin:read"]);
    const name = new URL(request.url).searchParams.get("nome");
    if (!name) return apiResponse({ success: false, error: "Informe a foto" }, { status: 400 });

    const buffer = readPhoto(user.orgId, name);
    if (!buffer) return apiResponse({ success: false, error: "Foto não encontrada" }, { status: 404 });

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
