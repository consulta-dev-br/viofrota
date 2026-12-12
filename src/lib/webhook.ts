import { db } from "./db";
import { hmacSha256, randomId } from "./security";

/**
 * Webhooks de saída assinados (mesmo contrato do consulta.dev.br):
 *   X-Webhook-Signature: v1=<HMAC-SHA256(secret, "<unixSeconds>.<rawBody>")>
 *   X-Webhook-Timestamp: <unixSeconds>
 *   X-Webhook-Id: <delivery_id>   (para deduplicação no receptor)
 *   X-Webhook-Event: <evento>
 * O receptor deve validar timestamp (±5 min), conferir a assinatura sobre
 * o corpo bruto e deduplicar por X-Webhook-Id antes de processar.
 */

export type WebhookEvent = "document.decoded" | "document.rejected";

export function signWebhook(secret: string, timestamp: number, rawBody: string): string {
  return `v1=${hmacSha256(secret, `${timestamp}.${rawBody}`)}`;
}

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [250, 750];
const TIMEOUT_MS = 4_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function dispatchWebhooksForUser(
  orgId: string,
  actorId: string,
  event: WebhookEvent,
  data: Record<string, unknown>,
): Promise<{ attempted: number; delivered: number }> {
  const endpoints = db
    .listWebhooks(orgId)
    .filter((w) => w.active && w.events.includes(event));

  let delivered = 0;

  for (const endpoint of endpoints) {
    const deliveryId = randomId("whd");
    const payloadData: Record<string, unknown> = { ...data };
    if (!endpoint.includePhoto) delete payloadData.photo_base64;

    const payload = {
      event,
      delivery_id: deliveryId,
      timestamp: new Date().toISOString(),
      data: payloadData,
    };
    const rawBody = JSON.stringify(payload);

    let attempts = 0;
    let ok = false;
    let statusCode: number | undefined;
    let errorMessage: string | undefined;

    while (attempts < MAX_ATTEMPTS && !ok) {
      attempts += 1;
      const timestamp = Math.floor(Date.now() / 1000);
      try {
        const response = await fetch(endpoint.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Webhook-Signature": signWebhook(endpoint.secret, timestamp, rawBody),
            "X-Webhook-Timestamp": String(timestamp),
            "X-Webhook-Id": deliveryId,
            "X-Webhook-Event": event,
          },
          body: rawBody,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        statusCode = response.status;
        ok = response.ok;
        if (!ok) errorMessage = `HTTP ${response.status}`;
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : "erro de rede";
      }
      if (!ok && attempts < MAX_ATTEMPTS) {
        await sleep(RETRY_DELAYS_MS[attempts - 1] ?? 750);
      }
    }

    db.saveWebhookDelivery({
      orgId,
      userId: actorId,
      webhookId: endpoint.id,
      event,
      ok,
      statusCode,
      attempts,
      error: ok ? undefined : errorMessage,
      snapshot: rawBody,
    });
    db.touchWebhook(endpoint.id, orgId, ok, statusCode);
    if (ok) delivered += 1;
  }

  return { attempted: endpoints.length, delivered };
}
