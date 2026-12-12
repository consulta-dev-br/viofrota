import { z } from "zod";

const email = z.string().trim().toLowerCase().email("Informe um e-mail válido").max(254);
const otpCode = z.string().regex(/^\d{6}$/, "Código deve ter 6 dígitos");

export const requestOtpSchema = z.object({ email });

export const verifyOtpSchema = z.object({ email, code: otpCode });

/** Payload Base64 do QR Code VIO (limite de 256 KB em base64). */
export const decodeSchema = z.object({
  payload_base64: z.string().min(16).max(256_000),
  include_photo_base64: z.boolean().optional().default(false),
});

export const motoristaSchema = z.object({
  payload_base64: z.string().min(16).max(256_000),
});

export const veiculoSchema = z.object({
  payload_base64: z.string().min(16).max(256_000),
  placa_informada: z.string().trim().max(10).optional(),
});

export const webhookEventSchema = z.enum(["document.decoded", "document.rejected"]);

export const createWebhookSchema = z.object({
  name: z.string().trim().min(1).max(80),
  url: z
    .string()
    .url("URL inválida")
    .max(2048)
    .refine((value) => {
      const url = new URL(value);
      return url.protocol === "https:" || ["localhost", "127.0.0.1"].includes(url.hostname);
    }, "Use HTTPS (HTTP só em localhost)"),
  secret: z.string().min(16).max(256),
  events: z.array(webhookEventSchema).min(1).max(2),
  include_photo: z.boolean().optional().default(false),
});

export const patchWebhookSchema = z.object({
  id: z.string().min(1).max(128),
  active: z.boolean(),
});

export const createOrgSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const switchOrgSchema = z.object({
  org_id: z.string().min(1).max(128),
});

export const addMemberSchema = z.object({
  org_id: z.string().min(1).max(128),
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["admin", "operator", "viewer"]),
});

export const API_KEY_SCOPES = [
  "decode",
  "motoristas:read",
  "motoristas:write",
  "veiculos:read",
  "veiculos:write",
  "checkin:read",
  "checkin:write",
  "consultas:read",
  "webhooks:manage",
  "mcp:tools",
] as const;

export const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1).max(API_KEY_SCOPES.length),
});

export const checkinSchema = z.object({
  payload_base64: z.string().min(16).max(256_000),
  /** Regra de liberação vinda do sistema do cliente (decisão final é dele). */
  regra_idade_minima: z.number().int().min(0).max(120).optional(),
});
