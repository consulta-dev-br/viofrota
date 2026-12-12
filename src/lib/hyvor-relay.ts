export interface HyvorRelaySendInput {
  to: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
}

export interface HyvorRelaySendResult {
  success: boolean;
  messageId?: string;
  sendId?: string;
  error?: string;
}

/**
 * Envio via Hyvor Relay (mesma conta do consulta.dev.br, remetente
 * diferenciado por fromName/fromEmail do viofrota via ambiente).
 */
export async function sendEmailViaHyvorRelay(input: HyvorRelaySendInput): Promise<HyvorRelaySendResult> {
  const apiUrl = (process.env.HYVOR_RELAY_API_URL || "https://relay.agende.ee/api/console").replace(/\/+$/, "");
  const apiKey = process.env.HYVOR_RELAY_API_KEY?.trim();
  const fromEmail = input.fromEmail || process.env.PLATFORM_EMAIL_FROM_EMAIL || "nao-responda@agende.ee";
  const fromName = input.fromName || process.env.PLATFORM_EMAIL_FROM_NAME || "viofrota";
  const replyTo = input.replyTo || process.env.PLATFORM_EMAIL_REPLY_TO || "";

  if (!apiKey) {
    return { success: false, error: "HYVOR_RELAY_API_KEY não configurada" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const payload: Record<string, unknown> = {
      from: fromName ? { name: fromName.replace(/"/g, ""), email: fromEmail } : fromEmail,
      to: input.to,
      subject: input.subject,
      body_text: input.bodyText,
      ...(input.bodyHtml ? { body_html: input.bodyHtml } : {}),
      ...(replyTo ? { headers: { "Reply-To": replyTo } } : {}),
    };

    const response = await fetch(`${apiUrl}/sends`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      return {
        success: false,
        error: typeof data.message === "string" ? data.message : `Hyvor Relay retornou erro HTTP ${response.status}`,
      };
    }
    return {
      success: true,
      messageId: typeof data.message_id === "string" ? data.message_id : data.id !== undefined ? String(data.id) : undefined,
      sendId: data.id !== undefined ? String(data.id) : undefined,
    };
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      return { success: false, error: "Tempo limite excedido ao comunicar com Hyvor Relay" };
    }
    return {
      success: false,
      error: `Falha ao enviar e-mail via Hyvor Relay: ${err instanceof Error ? err.message : "erro desconhecido"}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function hyvorConfigured(): boolean {
  return Boolean(process.env.HYVOR_RELAY_API_KEY?.trim());
}
