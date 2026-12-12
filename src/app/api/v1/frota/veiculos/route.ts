import { db } from "@/lib/db";
import { isValidPlaca, normalizePlaca } from "@/lib/rules";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { createVehicleSchema, updateVehicleSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "frota:read");
    return apiResponse({ success: true, veiculos: await db.listVeiculos(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "frota:write");
    const body = await readJson(request, createVehicleSchema);
    if (!isValidPlaca(body.placa)) {
      throw new ApiError(422, "INVALID_PLATE", "Placa em formato não reconhecido");
    }
    if (await db.findVeiculoByPlaca(user.orgId, body.placa)) {
      throw new ApiError(409, "PLATE_CONFLICT", "Já existe veículo com esta placa nesta organização");
    }
    const record = await db.saveVeiculo({
      orgId: user.orgId,
      userId: user.id,
      placa: normalizePlaca(body.placa),
      renavam: body.renavam,
      chassi: body.chassi,
      marcaModelo: body.marcaModelo,
      anoFabricacao: body.anoFabricacao,
      cor: body.cor,
      proprietario: body.proprietario,
      placaConfere: true,
      payloadHash: "manual",
      status: "available",
      tankCapacityL: body.tankCapacityL ?? null,
      odometerKm: body.odometerKm ?? 0,
      fuelType: body.fuelType,
      branch: body.branch,
      costCenter: body.costCenter,
      engineHours: body.engineHours,
      requiredCategory: body.requiredCategory,
      baseLat: body.baseLat,
      baseLng: body.baseLng,
      cep: body.cep,
      street: body.street,
      neighborhood: body.neighborhood,
      city: body.city,
      state: body.state,
      cityCode: body.cityCode,
    });
    return apiResponse({ success: true, veiculo: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "frota:write");
    const { id, status, ...rest } = await readJson(request, updateVehicleSchema);
    const patch: Record<string, unknown> = { ...rest };
    if (status) patch.status = status;
    if (typeof patch.placa === "string") {
      if (!isValidPlaca(patch.placa)) throw new ApiError(422, "INVALID_PLATE", "Placa em formato não reconhecido");
      patch.placa = normalizePlaca(patch.placa);
    }
    const updated = await db.updateVeiculo(
      user.orgId,
      id,
      patch as Parameters<typeof db.updateVeiculo>[2],
    );
    if (!updated) throw new ApiError(404, "NOT_FOUND", "Veículo não encontrado");
    return apiResponse({ success: true, veiculo: updated });
  } catch (error) {
    return errorResponse(error);
  }
}
