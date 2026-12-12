import { z } from "zod";
import { handleMcpRequest } from "@/lib/mcp";
import { apiResponse, errorResponse, readJson } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

/**
 * Endpoint MCP (JSON-RPC 2.0 sobre HTTP, stateless).
 * Autenticação: X-API-Key com escopo mcp:tools (agentes externos) ou sessão.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireUser(request);
    assertScope(ctx, "mcp:tools");
    const payload = await readJson(request, z.unknown(), 300_000);
    const result = await handleMcpRequest(ctx, payload);
    if (result === null) {
      return new Response(null, { status: 202, headers: { "Cache-Control": "no-store" } });
    }
    return apiResponse(result);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET() {
  return apiResponse(
    {
      success: false,
      error: "Transporte MCP stateless: use POST com JSON-RPC (initialize, tools/list, tools/call).",
      code: "METHOD_NOT_ALLOWED",
    },
    { status: 405 },
  );
}
