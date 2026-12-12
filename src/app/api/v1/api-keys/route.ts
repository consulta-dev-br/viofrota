import crypto from "node:crypto";
import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { createApiKeySchema } from "@/lib/schemas";
import { assertAdmin, requireUser } from "@/lib/require-user";
import { sha256 } from "@/lib/security";

function publicKey(k: Awaited<ReturnType<typeof db.listApiKeys>>[number]) {
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    lastFour: k.lastFour,
    scopes: k.scopes,
    active: k.active,
    lastUsedAt: k.lastUsedAt ?? null,
    expiresAt: k.expiresAt ?? null,
    createdAt: k.createdAt,
  };
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request, { sessionOnly: true });
    return apiResponse({ success: true, apiKeys: (await db.listApiKeys(user.orgId)).map(publicKey) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request, { sessionOnly: true });
    assertAdmin(user);
    const { name, scopes } = await readJson(request, createApiKeySchema);
    const rawKey = `vfk_${crypto.randomBytes(32).toString("hex")}`;
    const record = await db.createApiKey({
      orgId: user.orgId,
      name,
      keyHash: sha256(rawKey),
      prefix: rawKey.slice(0, 12),
      lastFour: rawKey.slice(-4),
      scopes: [...scopes],
      active: true,
    });
    // A chave completa aparece UMA vez, na criação.
    return apiResponse({ success: true, apiKey: publicKey(record), key: rawKey }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request, { sessionOnly: true });
    assertAdmin(user);
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return apiResponse({ success: false, error: "Informe o id" }, { status: 400 });
    const revoked = await db.revokeApiKey(user.orgId, id);
    return apiResponse({ success: revoked, message: revoked ? "Revogada" : "Chave não encontrada" });
  } catch (error) {
    return errorResponse(error);
  }
}
