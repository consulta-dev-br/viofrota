import { db } from "@/lib/db";
import { splitCents } from "@/lib/fleet-math";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { expenseSchema } from "@/lib/schemas";
import { z } from "zod";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["draft", "submitted", "approved", "rejected", "paid"]),
});

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "financeiro:manage");
    return apiResponse({ success: true, despesas: await db.listExpenses(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "financeiro:manage");
    const body = await readJson(request, expenseSchema);
    const record = await db.saveExpense({
      orgId: user.orgId,
      userId: user.id,
      category: body.category,
      description: body.description,
      amountCents: body.amountCents,
      supplier: body.supplier,
      vehicleId: body.vehicleId,
      costCenter: body.costCenter,
      competence: body.competence,
      status: "submitted",
      allocationsCents: splitCents(body.amountCents, body.splitParts ?? 1),
      externalId: body.externalId,
      hasReceipt: body.hasReceipt ?? false,
    });
    return apiResponse({ success: true, despesa: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "financeiro:manage");
    const { id, status } = await readJson(request, patchSchema);
    const updated = await db.updateExpenseStatus(user.orgId, id, status);
    return apiResponse({ success: !!updated, despesa: updated ?? null }, { status: updated ? 200 : 404 });
  } catch (error) {
    return errorResponse(error);
  }
}
