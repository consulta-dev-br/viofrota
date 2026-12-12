import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

const paymentSchema = z.object({
  subscriptionId: z.string().min(1),
  amountCents: z.number().int().positive(),
  externalRef: z.string().trim().min(1).max(160),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "billing:manage");
    const body = await readJson(request, paymentSchema);

    const subscription = (await db.listSubscriptions(user.orgId)).find((s) => s.id === body.subscriptionId);
    if (!subscription) return apiResponse({ success: false, error: "Fatura não encontrada" }, { status: 404 });

    const existing = await db.findBillingEntryByRef(user.orgId, body.externalRef);
    if (existing) {
      return apiResponse({ success: true, pagamento: existing, idempotent: true });
    }

    const entry = await db.saveBillingEntry({
      orgId: user.orgId,
      userId: user.id,
      subscriptionId: body.subscriptionId,
      type: "payment",
      amountCents: body.amountCents,
      occurredAt: new Date().toISOString(),
      externalRef: body.externalRef,
    });

    const entries = await db.listBillingEntries(user.orgId);
    const paidForSub = entries
      .filter((e) => e.subscriptionId === body.subscriptionId && e.type === "payment")
      .reduce((s, e) => s + e.amountCents, 0);
    if (paidForSub >= subscription.amountCents) {
      await db.updateSubscriptionStatus(user.orgId, subscription.id, "paid");
    }
    return apiResponse({ success: true, pagamento: entry }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
