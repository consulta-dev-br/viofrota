import { db, type StoredWebhookDelivery } from "./db";
import { hmacSha256, randomId } from "./security";

/**
 * Webhooks de saída assinados (mesmo contrato do consulta.dev.br) com
 * **fila durável**: a entrega é persistida como `pending` ANTES da primeira
 * tentativa; cada falha agenda a próxima com backoff (30s → 2min) e, após
 * 3 tentativas, vira `dead`. Pendentes vencidas são reprocessadas a cada
 * novo disparo e na consulta à lista de entregas (worker oportunístico).
 *
 * Headers por tentativa:
 *   X-Webhook-Signature: v1=<HMAC-SHA256(secret, "<unixSeconds>.<rawBody>")>
 *   X-Webhook-Timestamp, X-Webhook-Id (deduplicação), X-Webhook-Event
 */

export type WebhookEvent = "document.decoded" | "document.rejected";

export function signWebhook(secret: string, timestamp: number, rawBody: string): string {
  return `v1=${hmacSha256(secret, `${timestamp}.${rawBody}`)}`;
}

const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [30_000, 120_000];
const TIMEOUT_MS = 4_000;

/** Uma tentativa sobre uma entrega já persistida; atualiza o registro. */
async function attemptDelivery(delivery: StoredWebhookDelivery): Promise<boolean> {
  const url = delivery.url;
  const secret = delivery.secret;
  if (!url || !secret) {
    await db.updateWebhookDelivery(delivery.orgId, delivery.id, {
      status: "dead",
      ok: false,
      error: "destino/segredo ausentes na entrega",
      attempts: delivery.attempts,
    });
    return false;
  }

  const attempts = delivery.attempts + 1;
  const timestamp = Math.floor(Date.now() / 1000);
  let ok = false;
  let statusCode: number | undefined;
  let errorMessage: string | undefined;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Signature": signWebhook(secret, timestamp, delivery.snapshot),
        "X-Webhook-Timestamp": String(timestamp),
        "X-Webhook-Id": delivery.id,
        "X-Webhook-Event": delivery.event,
      },
      body: delivery.snapshot,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    statusCode = response.status;
    ok = response.ok;
    if (!ok) errorMessage = `HTTP ${response.status}`;
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "erro de rede";
  }

  const exhausted = attempts >= MAX_ATTEMPTS;
  await db.updateWebhookDelivery(delivery.orgId, delivery.id, {
    attempts,
    statusCode,
    error: ok ? undefined : errorMessage,
    ok,
    status: ok ? "delivered" : exhausted ? "dead" : "pending",
    nextAttemptAt:
      !ok && !exhausted ? new Date(Date.now() + BACKOFF_MS[attempts - 1]).toISOString() : undefined,
  });
  await db.touchWebhook(delivery.webhookId, delivery.orgId, ok, statusCode);
  return ok;
}

/** Reprocessa entregas pendentes vencidas da organização (worker oportunístico). */
export async function processDueDeliveries(orgId: string): Promise<{ attempted: number; delivered: number }> {
  const due = await db.listPendingWebhookDeliveries(orgId, new Date().toISOString());
  let delivered = 0;
  for (const delivery of due) {
    if (await attemptDelivery(delivery)) delivered += 1;
  }
  return { attempted: due.length, delivered };
}

export async function dispatchWebhooksForUser(
  orgId: string,
  actorId: string,
  event: WebhookEvent,
  data: Record<string, unknown>,
): Promise<{ attempted: number; delivered: number }> {
  // Primeiro resolve a fila antiga (recupera pendentes de quedas anteriores).
  await processDueDeliveries(orgId).catch(() => undefined);

  const endpoints = (await db.listWebhooks(orgId)).filter((w) => w.active && w.events.includes(event));

  let delivered = 0;

  for (const endpoint of endpoints) {
    const payloadData: Record<string, unknown> = { ...data };
    if (!endpoint.includePhoto) delete payloadData.photo_base64;

    const deliveryId = randomId("whd");
    const payload = {
      event,
      delivery_id: deliveryId,
      timestamp: new Date().toISOString(),
      data: payloadData,
    };

    // 1) Persiste a intenção (pending) ANTES de enviar — durável a quedas.
    const record = await db.saveWebhookDelivery({
      id: deliveryId,
      orgId,
      userId: actorId,
      webhookId: endpoint.id,
      event,
      ok: false,
      status: "pending",
      url: endpoint.url,
      secret: endpoint.secret,
      attempts: 0,
      snapshot: JSON.stringify(payload),
    } as Omit<StoredWebhookDelivery, "createdAt">);

    // 2) Primeira tentativa imediata; falhas viram retry agendado.
    if (await attemptDelivery(record)) delivered += 1;
  }

  return { attempted: endpoints.length, delivered };
}
