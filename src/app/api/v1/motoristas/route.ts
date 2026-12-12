import { db } from "@/lib/db";
import { decodePayload, VioClientError } from "@/lib/vio-client";
import { validateMotorista } from "@/lib/rules";
import { toStringFields } from "@/lib/audit";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { motoristaSchema } from "@/lib/schemas";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser, type ActorContext } from "@/lib/require-user";
import { sha256 } from "@/lib/security";
import { savePhoto } from "@/lib/photos";
import { dispatchWebhooksForUser } from "@/lib/webhook";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "motoristas:read");
    return apiResponse({ success: true, motoristas: await db.listMotoristas(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  let user: ActorContext | null = null;
  let payloadHash = "";
  try {
    user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "motoristas:write");
    const { payload_base64 } = await readJson(request, motoristaSchema);
    payloadHash = sha256(payload_base64).slice(0, 32);

    const result = await decodePayload(payload_base64, true);

    if (!result.success) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "motorista",
        sucesso: false,
        erro: result.error || "Falha de decodificação",
        campos: {},
        payloadHash,
      });
      return apiResponse({ success: false, error: result.error || "Não foi possível decodificar o documento" }, { status: 400 });
    }

    const validation = validateMotorista(result.data || {}, result.metadata?.template_name);
    const photoFile = result.photo_base64 ? savePhoto(user.orgId, payloadHash, result.photo_base64) : undefined;

    if (validation.problemas.length > 0) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "motorista",
        sucesso: false,
        erro: "Validação recusada",
        templateName: result.metadata?.template_name,
        campos: toStringFields(result.data || {}),
        payloadHash,
        photoFile,
        problemas: validation.problemas,
      });
      void dispatchWebhooksForUser(user.orgId, user.id, "document.rejected", {
        fluxo: "motorista",
        template_name: result.metadata?.template_name,
        campos: toStringFields(result.data || {}),
        problemas: validation.problemas,
        has_photo: Boolean(photoFile),
        photo_base64: result.photo_base64 || undefined,
      }).catch(() => undefined);
      return apiResponse(
        {
          success: false,
          code: "VALIDATION_FAILED",
          error: "Documento lido, mas não passou nas regras de validação",
          problemas: validation.problemas,
          validation,
        },
        { status: 422 },
      );
    }

    const record = await db.saveMotorista({
      orgId: user.orgId,
      userId: user.id,
      nome: validation.nome!,
      cpf: validation.cpf!,
      dataNascimento: validation.dataNascimento!,
      documento: validation.documento || "não identificado",
      tipoDocumento: validation.tipoDocumento,
      categoria: validation.categoria || undefined,
      validade: validation.validade || undefined,
      payloadHash,
      photoFile,
      templateName: result.metadata?.template_name,
    });

    await db.saveConsulta({
      orgId: user.orgId,
      userId: user.id,
      fluxo: "motorista",
      sucesso: true,
      templateName: result.metadata?.template_name,
      campos: toStringFields(result.data || {}),
      payloadHash,
      photoFile,
    });

    void dispatchWebhooksForUser(user.orgId, user.id, "document.decoded", {
      fluxo: "motorista",
      template_name: result.metadata?.template_name,
      campos: toStringFields(result.data || {}),
      motorista: record,
      has_photo: Boolean(photoFile),
      photo_base64: result.photo_base64 || undefined,
    }).catch(() => undefined);

    return apiResponse({ success: true, motorista: record, validation });
  } catch (error) {
    if (error instanceof VioClientError && user) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "motorista",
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

const phonePatchSchema = z.object({ id: z.string().min(1), phone: z.string().trim().min(8).max(20) });

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "motoristas:write");
    const { id, phone } = await readJson(request, phonePatchSchema);
    const updated = await db.updateMotoristaPhone(user.orgId, id, phone);
    return apiResponse({ success: !!updated, motorista: updated ?? null }, { status: updated ? 200 : 404 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "motoristas:write");
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return apiResponse({ success: false, error: "Informe o id" }, { status: 400 });
    const removed = await db.deleteMotorista(user.orgId, id);
    return apiResponse({ success: removed, message: removed ? "Removido" : "Registro não encontrado" });
  } catch (error) {
    return errorResponse(error);
  }
}
