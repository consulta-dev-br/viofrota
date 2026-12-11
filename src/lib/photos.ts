import fs from "node:fs";
import path from "node:path";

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

/** Persiste a foto e devolve o nome do arquivo (ou undefined se inválida/grande demais). */
export function savePhoto(userId: string, payloadHash: string, photoBase64: string): string | undefined {
  try {
    const clean = photoBase64.replace(/^data:image\/\w+;base64,/, "");
    const buffer = Buffer.from(clean, "base64");
    if (!buffer.length || buffer.length > MAX_PHOTO_BYTES) return undefined;
    const name = `${userId}_${payloadHash}.png`;
    fs.writeFileSync(path.join(photosDir(), name), buffer, { mode: 0o600 });
    return name;
  } catch {
    return undefined;
  }
}

/** Lê a foto validando o prefixo do dono. */
export function readPhoto(ownerId: string, name: string): Buffer | null {
  const safe = safeFileName(name);
  if (!safe || !safe.startsWith(`${ownerId}_`)) return null;
  try {
    return fs.readFileSync(path.join(photosDir(), safe));
  } catch {
    return null;
  }
}
