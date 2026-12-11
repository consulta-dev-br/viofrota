import { apiResponse } from "@/lib/request-security";

export async function GET() {
  return apiResponse({ status: "ok", service: "viofrota", timestamp: new Date().toISOString() });
}
