import nodemailer from "nodemailer";
import { hyvorConfigured, sendEmailViaHyvorRelay } from "./hyvor-relay";

type SmtpTransport = ReturnType<typeof nodemailer.createTransport>;

let transport: SmtpTransport | null = null;

function getTransport(): SmtpTransport | null {
  if (transport) return transport;
  const host = process.env.SMTP_HOST;
  const from = process.env.SMTP_FROM || process.env.PLATFORM_EMAIL_FROM_EMAIL;
  if (!host || !from) return null;

  const port = Number.parseInt(process.env.SMTP_PORT || "587", 10);
  transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: process.env.NODE_ENV === "production" && port !== 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transport;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

export function otpEmailHtml(code: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR"><body style="margin:0;background:#f4f7f8;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#17212b">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7f8;padding:40px 10px">
<tr><td align="center">
<table role="presentation" width="420" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;padding:32px">
<tr><td>
<p style="font-size:13px;color:#64748b;margin:0 0 8px">viofrota</p>
<h1 style="font-size:20px;margin:0 0 16px">Seu código de acesso</h1>
<p style="font-size:14px;margin:0 0 20px">Use o código abaixo para entrar. Ele expira em 10 minutos.</p>
<p style="font-size:32px;letter-spacing:8px;font-weight:700;text-align:center;background:#f1f5f9;border-radius:12px;padding:16px;margin:0">${escapeHtml(code)}</p>
<p style="font-size:12px;color:#94a3b8;margin:20px 0 0">Se você não solicitou este código, ignore este e-mail.</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
}

export interface EmailProviderStatus {
  hyvorConfigured: boolean;
  smtpConfigured: boolean;
  fromEmail: string;
  fromName: string;
  mode: "hyvor" | "smtp" | "dev-log" | "unconfigured";
}

/** Status do provedor de e-mail (sem segredos) para painel/diagnóstico. */
export function getEmailProviderStatus(): EmailProviderStatus {
  const hyvor = hyvorConfigured();
  const smtp = Boolean(process.env.SMTP_HOST && (process.env.SMTP_FROM || process.env.PLATFORM_EMAIL_FROM_EMAIL));
  return {
    hyvorConfigured: hyvor,
    smtpConfigured: smtp,
    fromEmail: process.env.PLATFORM_EMAIL_FROM_EMAIL || process.env.SMTP_FROM || "nao-responda@agende.ee",
    fromName: "viofrota",
    mode: hyvor ? "hyvor" : smtp ? "smtp" : process.env.NODE_ENV === "production" ? "unconfigured" : "dev-log",
  };
}

interface TransactionalEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  logLabel: string;
}

/**
 * Entrega transacional no padrão do consulta.dev.br:
 * 1) Hyvor Relay (se HYVOR_RELAY_API_KEY configurada), 2) SMTP como fallback,
 * 3) apenas em desenvolvimento sem provedor: log no console (nunca em produção).
 */
async function deliverTransactionalEmail({ to, subject, text, html, logLabel }: TransactionalEmail): Promise<void> {
  let relayError: string | undefined;

  if (hyvorConfigured()) {
    const relayResult = await sendEmailViaHyvorRelay({
      to,
      subject,
      bodyText: text,
      bodyHtml: html,
      fromName: "viofrota",
    });
    if (relayResult.success) {
      console.log(`[Email] ${logLabel} enviado via Hyvor Relay para ${to} (messageId: ${relayResult.messageId})`);
      return;
    }
    relayError = relayResult.error || "falha desconhecida";
    console.warn(`[Email] Falha no Hyvor Relay: ${relayError}. Tentando SMTP.`);
  }

  const smtpTransport = getTransport();
  if (smtpTransport) {
    const from = process.env.SMTP_FROM || process.env.PLATFORM_EMAIL_FROM_EMAIL || "nao-responda@agende.ee";
    await smtpTransport.sendMail({ from, to, subject, text, html });
    console.log(`[Email] ${logLabel} enviado via SMTP para ${to}`);
    return;
  }

  if (relayError) {
    throw new Error(`Hyvor Relay não enviou o e-mail: ${relayError}`);
  }

  if (process.env.NODE_ENV !== "production") {
    console.info(`[DEV EMAIL] ${logLabel} para ${to}\nAssunto: ${subject}\n${text}`);
    return;
  }

  throw new Error("Nenhum provedor de e-mail está configurado (defina HYVOR_RELAY_API_KEY ou SMTP_*)");
}

/** E-mail texto puro (alertas de vencimento). */
export async function sendTextEmail(to: string, subject: string, text: string): Promise<void> {
  await deliverTransactionalEmail({ to, subject, text, logLabel: "Alerta" });
}

/** Envia o OTP. Sem provedor em desenvolvimento, imprime no console. */
export async function sendOtpEmail(to: string, code: string): Promise<void> {
  await deliverTransactionalEmail({
    to,
    subject: "Seu código de acesso — viofrota",
    text: `Seu código de acesso: ${code}. Ele expira em 10 minutos.`,
    html: otpEmailHtml(code),
    logLabel: "OTP",
  });
}
