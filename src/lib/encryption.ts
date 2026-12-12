import crypto from "node:crypto";

/**
 * Criptografia em repouso (AES-256-GCM) para PII e fotos.
 *
 * Chave: DATA_ENCRYPTION_KEY
 *  - 64 caracteres hex (32 bytes) são usados diretamente;
 *  - qualquer outro valor com 32+ caracteres é derivado via SHA-256.
 * Em produção a chave é obrigatória (fail-closed). Em desenvolvimento,
 * na ausência da variável, deriva-se de SESSION_SECRET (ou de um segredo
 * local óbvio, apenas fora de produção).
 */

const ENCRYPTED_PREFIX = "v1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function getKey(): Buffer {
  const raw = process.env.DATA_ENCRYPTION_KEY;
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
    if (raw.length >= 32) return crypto.createHash("sha256").update(raw).digest();
    throw new Error("DATA_ENCRYPTION_KEY deve ter 64 caracteres hex ou ao menos 32 caracteres");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("DATA_ENCRYPTION_KEY é obrigatória em produção (openssl rand -hex 32)");
  }
  const fallback = process.env.SESSION_SECRET || "viofrota-dev-secret";
  return crypto.createHash("sha256").update(`viofrota-dev:${fallback}`).digest();
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX);
}

/** Formato binário: iv(12) || tag(16) || ciphertext */
export function encryptBytes(plain: Buffer): Buffer {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const cipherText = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, cipherText]);
}

export function decryptBytes(data: Buffer): Buffer {
  if (data.length < IV_BYTES + TAG_BYTES) throw new Error("Payload criptografado inválido");
  const iv = data.subarray(0, IV_BYTES);
  const tag = data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const cipherText = data.subarray(IV_BYTES + TAG_BYTES);
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(cipherText), decipher.final()]);
}

export function encryptString(plain: string): string {
  if (!plain) return plain;
  return ENCRYPTED_PREFIX + encryptBytes(Buffer.from(plain, "utf8")).toString("base64url");
}

/** Valores antigos em texto puro (pré-migração) são devolvidos como estão. */
export function decryptString(value: string): string {
  if (!isEncrypted(value)) return value;
  const bytes = Buffer.from(value.slice(ENCRYPTED_PREFIX.length), "base64url");
  return decryptBytes(bytes).toString("utf8");
}
