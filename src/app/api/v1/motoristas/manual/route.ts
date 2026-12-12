import { db } from "@/lib/db";
import { validateMotorista } from "@/lib/rules";
import { savePhoto } from "@/lib/photos";
import { sha256 } from "@/lib/security";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";
import { z } from "zod";

const manualSchema = z.object({
  nome: z.string().trim().min(1).max(120),
  cpf: z.string().trim().min(1).max(30),
  dataNascimento: z.string().trim().max(20).optional(),
  documento: z.string().trim().min(1).max(60),
  categoria: z.string().trim().max(20).optional(),
  validade: z.string().trim().max(20).optional(),
  phone: z.string().trim().max(20).optional(),
  photoBase64: z.string().max(4_000_000).optional(),
});

/**
 * Cadastro a partir dos campos já preenchidos/revisados (ex.: Autofill):
 * valida com as mesmas regras do scan e salva com a foto, se houver.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "motoristas:write");
    const body = await readJson(request, manualSchema, 5_000_000);

    const validation = validateMotorista(
      {
        nome: body.nome,
        cpf: body.cpf,
        data_nascimento: body.dataNascimento ?? "",
        registro: body.documento,
        categoria: body.categoria ?? "",
        validade: body.validade ?? "",
      },
      "CNH Digital",
    );
    if (validation.problemas.length > 0) {
      return apiResponse(
        { success: false, code: "VALIDATION_FAILED", error: "Dados não passaram nas regras", problemas: validation.problemas },
        { status: 422 },
      );
    }

    const payloadHash = sha256(`${body.nome}|${body.cpf}|${body.documento}`).slice(0, 32);
    const photoFile = body.photoBase64 ? savePhoto(user.orgId, payloadHash, body.photoBase64) : undefined;

    const record = await db.saveMotorista({
      orgId: user.orgId,
      userId: user.id,
      nome: validation.nome!,
      cpf: validation.cpf!,
      dataNascimento: validation.dataNascimento || "",
      documento: validation.documento || body.documento,
      tipoDocumento: validation.tipoDocumento,
      categoria: validation.categoria || undefined,
      validade: validation.validade || undefined,
      phone: body.phone,
      payloadHash,
      photoFile,
      templateName: "Autofill (campos revisados)",
    });

    await db.saveConsulta({
      orgId: user.orgId,
      userId: user.id,
      fluxo: "motorista",
      sucesso: true,
      templateName: "Autofill (campos revisados)",
      campos: { nome: record.nome, cpf: record.cpf, documento: record.documento },
      payloadHash,
      photoFile,
    });

    return apiResponse({ success: true, motorista: record, validation }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
