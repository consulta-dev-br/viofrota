import { db } from "@/lib/db";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { inventoryItemSchema, stockMovementSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "estoque:manage");
    return apiResponse({
      success: true,
      itens: await db.listInventoryItems(user.orgId),
      movimentos: await db.listStockMovements(user.orgId),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "estoque:manage");
    const body = await readJson(request, inventoryItemSchema);
    if (await db.findInventoryBySku(user.orgId, body.sku)) {
      throw new ApiError(409, "SKU_CONFLICT", "Já existe item com este SKU");
    }
    const record = await db.saveInventoryItem({
      orgId: user.orgId,
      userId: user.id,
      name: body.name,
      sku: body.sku,
      quantity: body.initialQuantity ?? 0,
      minQuantity: body.minQuantity ?? 0,
      unitCostCents: body.unitCostCents ?? 0,
      location: body.location,
    });
    if ((body.initialQuantity ?? 0) > 0) {
      await db.saveStockMovement({
        orgId: user.orgId,
        userId: user.id,
        itemId: record.id,
        type: "in",
        quantityDelta: body.initialQuantity!,
        reason: "saldo inicial",
      });
    }
    return apiResponse({ success: true, item: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "estoque:manage");
    const body = await readJson(request, stockMovementSchema);
    const item = await db.getInventoryItem(user.orgId, body.itemId);
    if (!item) throw new ApiError(404, "NOT_FOUND", "Item não encontrado");
    const delta = body.type === "out" ? -body.quantity : body.type === "in" ? body.quantity : body.quantity;
    if (body.type === "out" && item.quantity - body.quantity < 0) {
      throw new ApiError(422, "INSUFFICIENT_STOCK", "Saldo insuficiente para a saída");
    }
    const record = await db.saveStockMovement({
      orgId: user.orgId,
      userId: user.id,
      itemId: body.itemId,
      type: body.type,
      quantityDelta: delta,
      reason: body.reason,
      workOrderId: body.workOrderId,
    });
    const updated = await db.adjustInventory(user.orgId, item.id, delta);
    return apiResponse({ success: true, movimento: record, item: updated }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
