import { db } from "@/lib/db";
import { decodePayload, VioClientError } from "@/lib/vio-client";
import { validateMotorista, ageFromDate, parseDate } from "@/lib/rules";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { checkinSchema } from "@/lib/schemas";
import { requireUser } from "@/lib/require-user";

export async function GET() {
  try {
    const user = await requireUser();
    return apiResponse({ success: true, checkins: db.listCheckins(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Check-in de portaria: lê CNH/CIN e aplica a regra de liberação.
 * A DECISÃO final é do sistema do cliente — aqui registramos a sugestão.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const { payload_base64, regra_idade_minima } = await readJson(request, checkinSchema);

    const result = await decodePayload(payload_base64, false);
    if (!result.success) {
      return apiResponse({ success: false, error: result.error || "Não foi possível decodificar o documento" }, { status: 400 });
    }

    const validation = validateMotorista(result.data || {}, result.metadata?.template_name);

    const minAge = regra_idade_minima ?? Number.parseInt(process.env.MIN_DRIVER_AGE || "18", 10);
    const nascimento = parseDate(validation.dataNascimento);
    const idade = nascimento ? ageFromDate(nascimento) : null;
    const documentosOk = validation.problemas.length === 0;
    const idadeOk = idade !== null && idade >= minAge;
    const liberado = documentosOk && idadeOk;

    const record = db.saveCheckin({
      userId: user.id,
      nome: validation.nome || "não identificado",
      documento: validation.documento || "não identificado",
      tipoDocumento: validation.tipoDocumento,
      liberado,
      motivo: liberado
        ? "Regras atendidas"
        : [documentosOk ? null : validation.problemas.join("; "), idadeOk ? null : `Idade ${idade ?? "?"} abaixo do mínimo ${minAge}`]
            .filter(Boolean)
            .join(" | ") || "Regra não atendida",
    });

    return apiResponse({
      success: true,
      checkin: record,
      validation,
      /** Sugestão para o sistema do cliente decidir. */
      sugestao: liberado ? "liberar" : "bloquear",
    });
  } catch (error) {
    if (error instanceof VioClientError) {
      return apiResponse({ success: false, error: error.message, code: error.code }, { status: 502 });
    }
    return errorResponse(error);
  }
}
