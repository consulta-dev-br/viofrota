import { db } from "@/lib/db";
import { decodePayload, VioClientError } from "@/lib/vio-client";
import { validateVeiculo } from "@/lib/rules";
import { toStringFields } from "@/lib/audit";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { veiculoSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser, type ActorContext } from "@/lib/require-user";
import { sha256 } from "@/lib/security";
import { dispatchWebhooksForUser } from "@/lib/webhook";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "veiculos:read");
    return apiResponse({ success: true, veiculos: await db.listVeiculos(user.orgId) });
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
    assertScope(user, "veiculos:write");
    const { payload_base64, placa_informada } = await readJson(request, veiculoSchema);
    payloadHash = sha256(payload_base64).slice(0, 32);

    const result = await decodePayload(payload_base64, false);

    if (!result.success) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "veiculo",
        sucesso: false,
        erro: result.error || "Falha de decodificação",
        campos: {},
        payloadHash,
      });
      return apiResponse({ success: false, error: result.error || "Não foi possível decodificar o documento" }, { status: 400 });
    }

    const validation = validateVeiculo(result.data || {}, placa_informada);

    if (validation.problemas.length > 0) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "veiculo",
        sucesso: false,
        erro: "Validação recusada",
        templateName: result.metadata?.template_name,
        campos: toStringFields(result.data || {}),
        payloadHash,
        problemas: validation.problemas,
      });
      void dispatchWebhooksForUser(user.orgId, user.id, "document.rejected", {
        fluxo: "veiculo",
        template_name: result.metadata?.template_name,
        campos: toStringFields(result.data || {}),
        problemas: validation.problemas,
      }).catch(() => undefined);
      return apiResponse(
        {
          success: false,
          code: "VALIDATION_FAILED",
          error: "CRLV lido, mas não passou nas regras de validação",
          problemas: validation.problemas,
          validation,
        },
        { status: 422 },
      );
    }

    if (validation.placa && (await db.findVeiculoByPlaca(user.orgId, validation.placa))) {
      return apiResponse(
        { success: false, code: "PLATE_CONFLICT", error: "Já existe veículo com esta placa nesta organização" },
        { status: 409 },
      );
    }

    const record = await db.saveVeiculo({
      orgId: user.orgId,
      userId: user.id,
      placa: validation.placa!,
      renavam: validation.renavam!,
      chassi: validation.chassi || undefined,
      marcaModelo: validation.marcaModelo || "não identificado",
      anoFabricacao: validation.anoFabricacao || undefined,
      cor: validation.cor || undefined,
      proprietario: validation.proprietario!,
      placaConfere: validation.placaConfere,
      status: "available",
      tankCapacityL: null,
      payloadHash,
      templateName: result.metadata?.template_name,
    });

    await db.saveConsulta({
      orgId: user.orgId,
      userId: user.id,
      fluxo: "veiculo",
      sucesso: true,
      templateName: result.metadata?.template_name,
      campos: toStringFields(result.data || {}),
      payloadHash,
    });

    void dispatchWebhooksForUser(user.orgId, user.id, "document.decoded", {
      fluxo: "veiculo",
      template_name: result.metadata?.template_name,
      campos: toStringFields(result.data || {}),
      veiculo: record,
      has_photo: false,
    }).catch(() => undefined);

    return apiResponse({ success: true, veiculo: record, validation });
  } catch (error) {
    if (error instanceof VioClientError && user) {
      await db.saveConsulta({
        orgId: user.orgId,
        userId: user.id,
        fluxo: "veiculo",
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

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "veiculos:write");
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return apiResponse({ success: false, error: "Informe o id" }, { status: 400 });
    const removed = await db.deleteVeiculo(user.orgId, id);
    return apiResponse({ success: removed, message: removed ? "Removido" : "Registro não encontrado" });
  } catch (error) {
    return errorResponse(error);
  }
}
