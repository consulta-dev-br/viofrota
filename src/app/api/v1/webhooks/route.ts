import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { createWebhookSchema, patchWebhookSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";
import { processDueDeliveries } from "@/lib/webhook";

function publicWebhook(w: Awaited<ReturnType<typeof db.listWebhooks>>[number]) {
  return {
    id: w.id,
    name: w.name,
    url: w.url,
    events: w.events,
    includePhoto: w.includePhoto,
    active: w.active,
    lastStatus: w.lastStatus ?? null,
    lastDeliveredAt: w.lastDeliveredAt ?? null,
    secretLastFour: w.secret.slice(-4),
    createdAt: w.createdAt,
  };
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "webhooks:manage");
    await processDueDeliveries(user.orgId).catch(() => undefined);
    return apiResponse({
      success: true,
      webhooks: (await db.listWebhooks(user.orgId)).map(publicWebhook),
      deliveries: (await db.listWebhookDeliveries(user.orgId, 30)).map((d) => ({
        id: d.id,
        webhookId: d.webhookId,
        event: d.event,
        ok: d.ok,
        status: d.status ?? (d.ok ? "delivered" : "pending"),
        nextAttemptAt: d.nextAttemptAt ?? null,
        statusCode: d.statusCode ?? null,
        attempts: d.attempts,
        error: d.error ?? null,
        createdAt: d.createdAt,
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "webhooks:manage");
    const body = await readJson(request, createWebhookSchema);
    const record = await db.createWebhook({
      orgId: user.orgId,
      userId: user.id,
      name: body.name,
      url: body.url,
      secret: body.secret,
      events: body.events,
      includePhoto: body.include_photo,
      active: true,
    });
    return apiResponse({ success: true, webhook: publicWebhook(record) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "webhooks:manage");
    const { id, active } = await readJson(request, patchWebhookSchema);
    const updated = await db.setWebhookActive(user.orgId, id, active);
    return apiResponse({ success: updated, message: updated ? "Atualizado" : "Endpoint não encontrado" }, { status: updated ? 200 : 404 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "webhooks:manage");
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return apiResponse({ success: false, error: "Informe o id" }, { status: 400 });
    const removed = await db.deleteWebhook(user.orgId, id);
    return apiResponse({ success: removed, message: removed ? "Removido" : "Endpoint não encontrado" });
  } catch (error) {
    return errorResponse(error);
  }
}
