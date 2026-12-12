import { db } from "@/lib/db";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { checklistSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "operacoes:manage");
    return apiResponse({ success: true, checklists: await db.listChecklists(user.orgId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "operacoes:manage");
    const body = await readJson(request, checklistSchema);
    if (!(await db.getVeiculo(user.orgId, body.vehicleId))) {
      return apiResponse({ success: false, error: "Veículo não encontrado" }, { status: 404 });
    }
    const criticalFailures = body.answers.filter((a) => a.critical && a.result === "fail").length;
    const record = await db.saveChecklist({
      orgId: user.orgId,
      userId: user.id,
      vehicleId: body.vehicleId,
      templateName: body.templateName,
      version: body.version,
      answersJson: JSON.stringify(body.answers),
      criticalFailures,
      photoFile: body.hasPhoto ? "present" : undefined,
    });
    return apiResponse(
      { success: true, checklist: record, blockedWithdrawal: criticalFailures > 0 },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
