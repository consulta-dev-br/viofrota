import { db } from "@/lib/db";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

const generateSchema = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/, "Período YYYY-MM"),
  plan: z.string().trim().max(60).optional(),
  pricePerVehicleCents: z.number().int().min(0).optional(),
});

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "billing:manage");
    const subscriptions = await db.listSubscriptions(user.orgId);
    const entries = await db.listBillingEntries(user.orgId);
    const charged = entries.filter((e) => e.type === "charge").reduce((s, e) => s + e.amountCents, 0);
    const paid = entries.filter((e) => e.type === "payment").reduce((s, e) => s + e.amountCents, 0);
    const credits = entries.filter((e) => e.type === "credit").reduce((s, e) => s + e.amountCents, 0);
    return apiResponse({
      success: true,
      subscriptions,
      entries,
      summary: { chargedCents: charged, paidCents: paid, creditsCents: credits, balanceCents: charged - paid - credits },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "billing:manage");
    const body = await readJson(request, generateSchema);

    const periodStart = `${body.period}-01`;
    const existing = (await db.listSubscriptions(user.orgId)).find((s) => s.periodStart === periodStart);
    if (existing) {
      return apiResponse({ success: true, fatura: existing, idempotent: true });
    }

    const vehicles = await db.listVeiculos(user.orgId);
    const activeVehicles = vehicles.filter((v) => v.status !== "inactive").length;
    const pricePerVehicleCents =
      body.pricePerVehicleCents ?? Number.parseInt(process.env.BILLING_PRICE_PER_VEHICLE_CENTS || "3000", 10);
    const amountCents = activeVehicles * pricePerVehicleCents;
    const [year, month] = body.period.split("-").map(Number);
    const periodEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

    const subscription = await db.saveSubscription({
      orgId: user.orgId,
      plan: body.plan ?? "mensal",
      periodStart,
      periodEnd,
      pricePerVehicleCents,
      activeVehicles,
      amountCents,
      status: "issued",
    });
    await db.saveBillingEntry({
      orgId: user.orgId,
      userId: user.id,
      subscriptionId: subscription.id,
      type: "charge",
      amountCents,
      occurredAt: new Date().toISOString(),
      externalRef: `invoice:${user.orgId}:${body.period}`,
    });
    return apiResponse({ success: true, fatura: subscription }, { status: 201 });
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error);
    return errorResponse(error);
  }
}
