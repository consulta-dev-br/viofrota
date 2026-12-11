import { revokeCurrentSession } from "@/lib/auth";
import { apiResponse } from "@/lib/request-security";

export async function POST() {
  await revokeCurrentSession();
  return apiResponse({ success: true, message: "Sessão encerrada" });
}
