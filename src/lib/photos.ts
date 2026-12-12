import fs from "node:fs";
import path from "node:path";
import { decryptBytes, encryptBytes } from "./encryption";

const ENC_MAGIC = Buffer.from("VFENC1\n", "utf8");

/**
 * Fotos dos documentos (PNG Base64 retornado pelo motor) ficam em
 * .data/photos/ como arquivo — nunca dentro do JSON de dados.
 * Nome do arquivo: <userId>_<payloadHash>.png (o roteador valida o prefixo
 * do usuário dono antes de servir).
 */

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

function photosDir(): string {
  const dir = path.join(process.env.DATA_DIR || path.join(process.cwd(), ".data"), "photos");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function safeFileName(name: string): string | null {
  return /^[\w-]+_[\w-]+\.png$/.test(name) ? name : null;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Persiste a foto e devolve o nome do arquivo (ou undefined se inválida/grande demais). */
export function savePhoto(userId: string, payloadHash: string, photoBase64: string): string | undefined {
  try {
    const clean = photoBase64.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(clean, "base64");
    if (!buffer.length || buffer.length > MAX_PHOTO_BYTES) return undefined;
    if (!buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return undefined;
    const name = `${userId}_${payloadHash}.png`;
    fs.writeFileSync(path.join(photosDir(), name), Buffer.concat([ENC_MAGIC, encryptBytes(buffer)]), { mode: 0o600 });
    return name;
  } catch {
    return undefined;
  }
}

/** Remove fotos órfãs (não referenciadas por motorista/check-in/consulta). */
export function pruneUnreferencedPhotos(referenced: ReadonlySet<string>): void {
  try {
    for (const name of fs.readdirSync(photosDir())) {
      if (!safeFileName(name) || !referenced.has(name)) {
        try { fs.unlinkSync(path.join(photosDir(), name)); } catch { /* arquivo transitório */ }
      }
    }
  } catch { /* diretório ainda não existe */ }
}

/** Lê a foto validando o prefixo do dono. */
export function readPhoto(ownerId: string, name: string): Buffer | null {
  const safe = safeFileName(name);
  if (!safe || !safe.startsWith(`${ownerId}_`)) return null;
  try {
    const raw = fs.readFileSync(path.join(photosDir(), safe));
    // Arquivos legados (PNG puro) continuam legíveis; novos vêm criptografados.
    if (raw.subarray(0, ENC_MAGIC.length).equals(ENC_MAGIC)) {
      return decryptBytes(raw.subarray(ENC_MAGIC.length));
    }
    return raw;
  } catch {
    return null;
  }
}
