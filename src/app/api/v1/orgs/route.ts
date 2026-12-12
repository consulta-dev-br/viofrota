import { getSessionToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { ApiError, apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { addMemberSchema, createOrgSchema, switchOrgSchema } from "@/lib/schemas";
import { requireUser } from "@/lib/require-user";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request, { sessionOnly: true });
    const orgs = [];
    for (const { org, role } of await db.listOrgsForUser(user.id)) {
      const members = await db.listMembers(org.id);
      orgs.push({
        id: org.id,
        name: org.name,
        role,
        members: members.map((m) => ({ id: m.id, email: m.email, role: m.role, linked: Boolean(m.userId) })),
      });
    }
    return apiResponse({ success: true, orgs, activeOrgId: user.orgId });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request, { sessionOnly: true });
    const { name } = await readJson(request, createOrgSchema);
    const org = await db.createOrg(user.id, user.email ?? "", name);
    const token = await getSessionToken();
    if (token) await db.setSessionOrg(token, org.id);
    return apiResponse({ success: true, org: { id: org.id, name: org.name } }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request, { sessionOnly: true });
    const { org_id } = await readJson(request, switchOrgSchema);
    const membership = await db.getMembership(org_id, user.id);
    if (!membership) throw new ApiError(403, "NOT_MEMBER", "Você não é membro desta organização");
    const token = await getSessionToken();
    if (!token || !await db.setSessionOrg(token, org_id)) {
      throw new ApiError(401, "UNAUTHENTICATED", "Sessão inválida");
    }
    return apiResponse({ success: true, activeOrgId: org_id });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireUser(request, { sessionOnly: true });
    const { org_id, email, role } = await readJson(request, addMemberSchema);
    const membership = await db.getMembership(org_id, user.id);
    if (!membership || membership.role !== "admin") {
      throw new ApiError(403, "FORBIDDEN_ROLE", "Apenas administradores convidam membros");
    }
    const member = await db.addMember(org_id, email, role);
    return apiResponse(
      { success: true, member: { id: member.id, email: member.email, role: member.role, linked: Boolean(member.userId) } },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
