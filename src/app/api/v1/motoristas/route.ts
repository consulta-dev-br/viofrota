import { db } from "@/lib/db";
import { decodePayload, VioClientError } from "@/lib/vio-client";
import { validateMotorista } from "@/lib/rules";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { motoristaSchema } from "@/lib/schemas";
import { requireUser } from "@/lib/require-user";
import { sha256 } from "@/lib/security";

export async function GET() {
  try {
    const user = await requireUser();
    return apiResponse({ success: true, motoristas: db.listMotoristas(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const { payload_base64 } = await readJson(request, motoristaSchema);

    const result = await decodePayload(payload_base64, false);
    if (!result.success) {
      return apiResponse({ success: false, error: result.error || "Não foi possível decodificar o documento" }, { status: 400 });
    }

    const validation = validateMotorista(result.data || {}, result.metadata?.template_name);
    if (validation.problemas.length > 0) {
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

    const record = db.saveMotorista({
      userId: user.id,
      nome: validation.nome!,
      cpf: validation.cpf!,
      dataNascimento: validation.dataNascimento!,
      documento: validation.documento || "não identificado",
      tipoDocumento: validation.tipoDocumento,
      categoria: validation.categoria || undefined,
      validade: validation.validade || undefined,
      payloadHash: sha256(payload_base64).slice(0, 32),
      templateName: result.metadata?.template_name,
    });

    return apiResponse({ success: true, motorista: record, validation });
  } catch (error) {
    if (error instanceof VioClientError) {
      return apiResponse({ success: false, error: error.message, code: error.code }, { status: 502 });
    }
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return apiResponse({ success: false, error: "Informe o id" }, { status: 400 });
    const removed = db.deleteMotorista(user.id, id);
    return apiResponse({ success: removed, message: removed ? "Removido" : "Registro não encontrado" });
  } catch (error) {
    return errorResponse(error);
  }
}
