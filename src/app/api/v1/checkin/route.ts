import { db } from "@/lib/db";
import { decodePayload, VioClientError } from "@/lib/vio-client";
import { validateMotorista, ageFromDate, parseDate } from "@/lib/rules";
import { toStringFields } from "@/lib/audit";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { checkinSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser, type ActorContext } from "@/lib/require-user";
import { sha256 } from "@/lib/security";
import { savePhoto } from "@/lib/photos";
import { dispatchWebhooksForUser } from "@/lib/webhook";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "checkin:read");
    return apiResponse({ success: true, checkins: await db.listCheckins(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Check-in de portaria: lê CNH/CIN e aplica a regra de liberação.
 * A DECISÃO final é do sistema do cliente — aqui registramos a sugestão.
 */
export async function POST(request: Request) {
  let user: ActorContext | null = null;
  let payloadHash = "";
  try {
    user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "checkin:write");
    const { payload_base64, regra_idade_minima } = await readJson(request, checkinSchema);
    payloadHash = sha256(payload_base64).slice(0, 32);

    const result = await decodePayload(payload_base64, true);

    if (!result.success) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "checkin",
        sucesso: false,
        erro: result.error || "Falha de decodificação",
        campos: {},
        payloadHash,
      });
      return apiResponse({ success: false, error: result.error || "Não foi possível decodificar o documento" }, { status: 400 });
    }

    const validation = validateMotorista(result.data || {}, result.metadata?.template_name);
    const photoFile = result.photo_base64 ? savePhoto(user.orgId, payloadHash, result.photo_base64) : undefined;

    const minAge = regra_idade_minima ?? Number.parseInt(process.env.MIN_DRIVER_AGE || "18", 10);
    const nascimento = parseDate(validation.dataNascimento);
    const idade = nascimento ? ageFromDate(nascimento) : null;
    const documentosOk = validation.problemas.length === 0;
    const idadeOk = idade !== null && idade >= minAge;
    const liberado = documentosOk && idadeOk;
    const motivo = liberado
      ? "Regras atendidas"
      : [documentosOk ? null : validation.problemas.join("; "), idadeOk ? null : `Idade ${idade ?? "?"} abaixo do mínimo ${minAge}`]
          .filter(Boolean)
          .join(" | ") || "Regra não atendida";

    const record = await db.saveCheckin({
      orgId: user.orgId,
      userId: user.id,
      nome: validation.nome || "não identificado",
      documento: validation.documento || "não identificado",
      tipoDocumento: validation.tipoDocumento,
      liberado,
      motivo,
      photoFile,
    });

    await db.saveConsulta({
      orgId: user.orgId,
      userId: user.id,
      fluxo: "checkin",
      sucesso: liberado,
      erro: liberado ? undefined : motivo,
      templateName: result.metadata?.template_name,
      campos: toStringFields(result.data || {}),
      payloadHash,
      photoFile,
      problemas: documentosOk ? undefined : validation.problemas,
    });
    void dispatchWebhooksForUser(user.orgId, user.id, "document.decoded", {
      fluxo: "checkin",
      template_name: result.metadata?.template_name,
      campos: toStringFields(result.data || {}),
      checkin: record,
      has_photo: Boolean(photoFile),
      photo_base64: result.photo_base64 || undefined,
    }).catch(() => undefined);

    return apiResponse({
      success: true,
      checkin: record,
      validation,
      /** Sugestão para o sistema do cliente decidir. */
      sugestao: liberado ? "liberar" : "bloquear",
    });
  } catch (error) {
    if (error instanceof VioClientError && user) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "checkin",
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
