import { db } from "@/lib/db";
import {
  activateWithApproval,
  AUTOMATION_TEMPLATES,
  AutomationError,
  requestApproval,
  runAutomation,
} from "@/lib/automation-engine";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { automationActionSchema, createAutomationSchema } from "@/lib/schemas";
import { assertCanWrite, assertScope, requireUser } from "@/lib/require-user";

async function loadOwned(user: { orgId: string }, id: string) {
  const auto = await db.getAutomation(user.orgId, id);
  if (!auto) throw new ApiError(404, "NOT_FOUND", "Automação não encontrada");
  return auto;
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "automacoes:manage");
    return apiResponse({
      success: true,
      templates: AUTOMATION_TEMPLATES,
      automations: await db.listAutomations(user.orgId),
      runs: await db.listAutomationRuns(user.orgId, undefined, 20),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "automacoes:manage");
    const body = await readJson(request, createAutomationSchema);
    const template = AUTOMATION_TEMPLATES.find((t) => t.templateId === body.templateId);
    if (!template) throw new ApiError(422, "TEMPLATE_NOT_IMPLEMENTED", `Template ${body.templateId} ainda não tem executor`);
    const record = await db.saveAutomation({
      orgId: user.orgId,
      userId: user.id,
      templateId: body.templateId,
      name: body.name ?? template.name,
      status: "draft",
      version: 1,
      scopeType: body.scopeVehicleId ? "vehicle" : "all_active_vehicles",
      scopeVehicleId: body.scopeVehicleId,
      conditionsJson: JSON.stringify({ operator: "AND", rules: body.conditions ?? template.defaultConditions }),
      actionsJson: JSON.stringify([{ type: "create_occurrence" }, { type: "notify", channel: "in_app" }]),
      cooldownHours: body.cooldownHours,
      escalationHours: body.escalationHours,
    });
    return apiResponse({ success: true, automacao: record }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    assertCanWrite(user);
    assertScope(user, "automacoes:manage");
    const { id, action, token } = await readJson(request, automationActionSchema);
    const automation = await loadOwned(user, id);

    switch (action) {
      case "preview": {
        const preview = await runAutomation(user, automation, { dryRun: true });
        return apiResponse({ success: true, preview });
      }
      case "request_approval": {
        const approval = await requestApproval(user, automation);
        return apiResponse({ success: true, approval });
      }
      case "activate": {
        if (!token) throw new ApiError(422, "TOKEN_REQUIRED", "Informe o token de aprovação");
        try {
          const updated = await activateWithApproval(user, automation, token);
          return apiResponse({ success: true, automacao: updated });
        } catch (error) {
          if (error instanceof AutomationError) throw new ApiError(403, error.code, error.message);
          throw error;
        }
      }
      case "pause": {
        const updated = await db.updateAutomation(user.orgId, id, { status: "paused" });
        return apiResponse({ success: true, automacao: updated });
      }
      case "run": {
        if (automation.status !== "active") {
          throw new ApiError(409, "NOT_ACTIVE", "Automação precisa estar ativa (aprovada) para executar");
        }
        const run = await runAutomation(user, automation, { dryRun: false });
        return apiResponse({ success: true, run });
      }
    }
  } catch (error) {
    return errorResponse(error);
  }
}
