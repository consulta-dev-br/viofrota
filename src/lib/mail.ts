import nodemailer from "nodemailer";

type SmtpTransport = ReturnType<typeof nodemailer.createTransport>;

let transport: SmtpTransport | null = null;
let warned = false;

function getTransport(): SmtpTransport | null {
  if (transport) return transport;
  const host = process.env.SMTP_HOST;
  const from = process.env.SMTP_FROM;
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
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 10px;background:#f4f7f8">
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

/** E-mail texto puro (alertas). Em produção sem SMTP, falha — nunca simula envio. */
export async function sendTextEmail(to: string, subject: string, text: string): Promise<void> {
  const smtp = getTransport();
  if (!smtp) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SMTP não configurado: e-mail não pode ser entregue");
    }
    console.info(`[mail:dev] para=${to} assunto="${subject}"\n${text}`);
    return;
  }
  await smtp.sendMail({ from: process.env.SMTP_FROM, to, subject, text });
}

/** Envia o OTP. Sem SMTP configurado (dev), imprime no console. */
export async function sendOtpEmail(to: string, code: string): Promise<void> {
  const smtp = getTransport();
  if (!smtp) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SMTP não configurado: OTP não pode ser entregue nem registrado em log");
    }
    if (!warned) {
      console.warn("[mail] SMTP não configurado — código OTP no console (apenas desenvolvimento)");
      warned = true;
    }
    console.info(`[otp] ${to} → ${code}`);
    return;
  }
  await smtp.sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject: "Seu código de acesso — viofrota",
    text: `Seu código de acesso: ${code}. Ele expira em 10 minutos.`,
    html: otpEmailHtml(code),
  });
}
