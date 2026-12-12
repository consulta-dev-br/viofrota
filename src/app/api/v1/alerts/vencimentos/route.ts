import { db } from "@/lib/db";
import { getExpiringItems, expirySummary } from "@/lib/expiry";
import { sendTextEmail } from "@/lib/mail";
import { ApiError, apiResponse, errorResponse } from "@/lib/request-security";
import { assertScope, requireUser } from "@/lib/require-user";

function windowDays(url: string): number {
  const raw = Number(new URL(url).searchParams.get("dias") || 90);
  return Number.isInteger(raw) && raw > 0 ? Math.min(raw, 365) : 90;
}

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    assertScope(user, "consultas:read");
    const items = getExpiringItems(user.orgId, windowDays(request.url));
    return apiResponse({ success: true, items, summary: expirySummary(items) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Envia o resumo por e-mail para EXPIRY_ALERT_EMAIL (ou para o e-mail do
 * solicitante). Pensado para cron externo: `curl -X POST .../digest` com
 * sessão/chave admin. Sem itens, não envia nada.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    if (user.via === "session" && user.role === "viewer") {
      throw new ApiError(403, "FORBIDDEN_ROLE", "Papel visualizador não pode disparar alertas");
    }
    assertScope(user, "consultas:read");
    const items = getExpiringItems(user.orgId, windowDays(request.url));
    const summary = expirySummary(items);
    if (!items.length) {
      return apiResponse({ success: true, sent: false, reason: "NO_ITEMS", summary });
    }
    const to = process.env.EXPIRY_ALERT_EMAIL || user.email;
    if (!to) throw new ApiError(400, "NO_RECIPIENT", "Configure EXPIRY_ALERT_EMAIL ou use sessão com e-mail");
    const lines = items.map(
      (i) => `- ${i.nome} (${i.documento}): validade ${i.validade} (${i.daysUntil < 0 ? `vencido há ${-i.daysUntil}d` : `vence em ${i.daysUntil}d`})`,
    );
    await sendTextEmail(
      to,
      `viofrota — vencimentos: ${summary.overdue} vencidos, ${summary.critical} críticos, ${summary.warning} em atenção`,
      `Documentos da organização que vencem na janela:\n\n${lines.join("\n")}\n`,
    );
    return apiResponse({ success: true, sent: true, to, items: items.length, summary });
  } catch (error) {
    return errorResponse(error);
  }
}
