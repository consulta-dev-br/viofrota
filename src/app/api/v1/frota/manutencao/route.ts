import { db } from "@/lib/db";
import { maintenanceDue } from "@/lib/fleet-math";
import { parseDate } from "@/lib/rules";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { maintenancePlanSchema, workOrderSchema } from "@/lib/schemas";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

const createSchema = z.object({
  kind: z.enum(["plan", "work_order"]),
  plan: maintenancePlanSchema.optional(),
  workOrder: workOrderSchema.optional(),
}).refine((v) => (v.kind === "plan" ? !!v.plan : !!v.workOrder), "Informe plan ou workOrder conforme kind");

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["draft", "pending_approval", "approved", "in_progress", "awaiting_check", "completed", "cancelled"]),
});

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "operacoes:manage");
    const plans = await db.listMaintenancePlans(user.orgId);
    const vehicles = await db.listVeiculos(user.orgId);
    const due = plans.filter((plan) => {
      const vehicle = vehicles.find((v) => v.id === plan.vehicleId);
      const last = plan.lastServiceKm ?? 0;
      const byKm = plan.intervalKm != null && (vehicle?.odometerKm ?? 0) - last >= plan.intervalKm;
      const deadline = plan.lastServiceAt && plan.intervalDays != null
        ? new Date(parseDate(plan.lastServiceAt)!.getTime() + plan.intervalDays * 86_400_000)
        : null;
      return maintenanceDue(vehicle?.odometerKm ?? 0, byKm ? 0 : null, new Date(), deadline) || byKm;
    });
    return apiResponse({
      success: true,
      plans,
      workOrders: await db.listWorkOrders(user.orgId),
      duePlanIds: due.map((d) => d.id),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "operacoes:manage");
    const body = await readJson(request, createSchema);

    if (body.kind === "plan") {
      const record = await db.saveMaintenancePlan({ orgId: user.orgId, userId: user.id, ...body.plan! });
      return apiResponse({ success: true, plan: record }, { status: 201 });
    }
    const wo = body.workOrder!;
    const record = await db.saveWorkOrder({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: wo.vehicleId,
      planId: wo.planId,
      title: wo.title,
      status: "draft",
      budgetCents: wo.budgetCents ?? null,
      odometerKm: wo.odometerKm ?? null,
      dueAt: wo.dueAt,
      kind: wo.kind ?? "corrective",
      actualCostCents: wo.actualCostCents ?? null,
      hasReceipt: wo.hasReceipt ?? false,
      component: wo.component,
      openedAt: new Date().toISOString(),
      closedAt: null,
    });
    return apiResponse({ success: true, workOrder: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "operacoes:manage");
    const { id, status } = await readJson(request, patchSchema);
    const updated = await db.updateWorkOrder(user.orgId, id, {
      status,
      closedAt: status === "completed" || status === "cancelled" ? new Date().toISOString() : undefined,
    });
    if (!updated) throw new ApiError(404, "NOT_FOUND", "OS não encontrada");
    return apiResponse({ success: true, workOrder: updated });
  } catch (error) {
    return errorResponse(error);
  }
}
