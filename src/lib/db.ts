import fs from "node:fs";
import path from "node:path";
import { hashOtp, randomId, randomToken, safeEqual, sha256 } from "./security";
import { pruneUnreferencedPhotos } from "./photos";

/**
 * Armazenamento em arquivo JSON simples, na mesma filosofia do consulta.dev.br
 * para ambientes pequenos. NÃO gravar PII em log; os dados do documento ficam
 * criptografados? — por ora em claro apenas no diretório .data (0700/0600),
 * que não é versionado. Ver docs/04-arquitetura.md para evoluir a SQLite.
 */

interface StoredUser {
  id: string;
  email: string;
  createdAt: string;
}

interface StoredOtp {
  emailHash: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

interface StoredRateLimit {
  count: number;
  resetAt: number;
}

interface StoredMotorista {
  id: string;
  userId: string;
  nome: string;
  cpf: string;
  dataNascimento: string;
  documento: string;
  tipoDocumento: string;
  categoria?: string;
  validade?: string;
  payloadHash: string;
  photoFile?: string;
  templateName?: string;
  createdAt: string;
}

interface StoredVeiculo {
  id: string;
  userId: string;
  placa: string;
  renavam: string;
  chassi?: string;
  marcaModelo: string;
  anoFabricacao?: string;
  cor?: string;
  proprietario: string;
  placaConfere: boolean;
  payloadHash: string;
  templateName?: string;
  createdAt: string;
}

interface StoredCheckin {
  id: string;
  userId: string;
  nome: string;
  documento: string;
  tipoDocumento: string;
  liberado: boolean;
  motivo: string;
  photoFile?: string;
  createdAt: string;
}

/** Auditoria: TODA consulta realizada (sucesso ou falha) fica registrada. */
interface StoredConsulta {
  id: string;
  userId: string;
  fluxo: "motorista" | "veiculo" | "checkin" | "decode";
  sucesso: boolean;
  erro?: string;
  templateName?: string;
  /** Campos completos decodificados do documento. */
  campos: Record<string, string>;
  payloadHash: string;
  photoFile?: string;
  problemas?: string[];
  createdAt: string;
}

interface DatabaseSchema {
  users: StoredUser[];
  otps: StoredOtp[];
  sessions: StoredSession[];
  rateLimits: Record<string, StoredRateLimit>;
  motoristas: StoredMotorista[];
  veiculos: StoredVeiculo[];
  checkins: StoredCheckin[];
  consultas: StoredConsulta[];
}

const EMPTY: DatabaseSchema = {
  users: [],
  otps: [],
  sessions: [],
  rateLimits: {},
  motoristas: [],
  veiculos: [],
  checkins: [],
  consultas: [],
};

function dataDir(): string {
  return process.env.DATA_DIR || path.join(process.cwd(), ".data");
}

function dbFile(): string {
  return path.join(dataDir(), "db.json");
}

function loadDB(): DatabaseSchema {
  let raw: string;
  try {
    raw = fs.readFileSync(dbFile(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return structuredClone(EMPTY);
    throw error;
  }
  // Corrupção NÃO vira "banco vazio": falhar fechado preserva o arquivo para recuperação.
  const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
  const merged: DatabaseSchema = { ...structuredClone(EMPTY), ...parsed };
  for (const key of ["users", "otps", "sessions", "motoristas", "veiculos", "checkins", "consultas"] as const) {
    if (!Array.isArray(merged[key])) throw new Error(`Banco inválido: coleção ${key} ausente`);
  }
  if (!merged.rateLimits || typeof merged.rateLimits !== "object" || Array.isArray(merged.rateLimits)) {
    throw new Error("Banco inválido: rateLimits ausente");
  }
  return merged;
}

function saveDB(data: DatabaseSchema): void {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = dbFile();
  const tmp = `${target}.${process.pid}.${randomToken().slice(0, 12)}.tmp`;
  const fd = fs.openSync(tmp, "w", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2), "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  // Backup da última versão válida antes de substituir.
  try { fs.copyFileSync(target, `${target}.bak`); } catch { /* primeira escrita */ }
  fs.renameSync(tmp, target);
}

function referencedPhotos(data: DatabaseSchema): Set<string> {
  const refs = new Set<string>();
  for (const m of data.motoristas) if (m.photoFile) refs.add(m.photoFile);
  for (const c of data.checkins) if (c.photoFile) refs.add(c.photoFile);
  for (const c of data.consultas) if (c.photoFile) refs.add(c.photoFile);
  return refs;
}

function retentionDays(): number {
  const parsed = Number.parseInt(process.env.CONSULTA_RETENTION_DAYS || "365", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 365;
}

function maxConsultasPerUser(): number {
  const parsed = Number.parseInt(process.env.CONSULTAS_PER_USER_MAX || "2000", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 2000;
}

const OTP_TTL_MS = 10 * 60 * 1000;

export const db = {
  // ── Usuários / sessões ─────────────────────────────
  getUserByEmail(email: string): StoredUser | null {
    const normalized = email.trim().toLowerCase();
    return loadDB().users.find((u) => u.email === normalized) ?? null;
  },

  createUser(email: string): StoredUser {
    const data = loadDB();
    const user: StoredUser = {
      id: randomId("usr"),
      email: email.trim().toLowerCase(),
      createdAt: new Date().toISOString(),
    };
    data.users.push(user);
    saveDB(data);
    return user;
  },

  createSession(userId: string, ttlSeconds = 7 * 24 * 60 * 60): string {
    const data = loadDB();
    const token = randomToken();
    data.sessions.push({
      tokenHash: sha256(token),
      userId,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    // Limpa sessões expiradas
    data.sessions = data.sessions.filter((s) => s.expiresAt > Date.now());
    saveDB(data);
    return token;
  },

  getUserBySessionToken(token: string): StoredUser | null {
    const data = loadDB();
    const tokenHash = sha256(token);
    const session = data.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());
    if (!session) return null;
    return data.users.find((u) => u.id === session.userId) ?? null;
  },

  revokeSession(token: string): void {
    const data = loadDB();
    const tokenHash = sha256(token);
    data.sessions = data.sessions.filter((s) => s.tokenHash !== tokenHash);
    saveDB(data);
  },

  revokeAllSessions(userId: string): void {
    const data = loadDB();
    data.sessions = data.sessions.filter((s) => s.userId !== userId);
    saveDB(data);
  },

  // ── OTP ────────────────────────────────────────────
  saveOtp(email: string, code: string): void {
    const data = loadDB();
    const emailHash = sha256(email.trim().toLowerCase());
    data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
    data.otps.push({
      emailHash,
      codeHash: hashOtp(code),
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0,
    });
    saveDB(data);
  },

  verifyOtp(email: string, code: string): "valid" | "expired" | "invalid" | "locked" {
    const data = loadDB();
    const emailHash = sha256(email.trim().toLowerCase());
    const record = data.otps.find((o) => o.emailHash === emailHash);
    if (!record) return "invalid";
    if (record.expiresAt < Date.now()) {
      data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
      saveDB(data);
      return "expired";
    }
    if (record.attempts >= 5) {
      data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
      saveDB(data);
      return "locked";
    }
    record.attempts += 1;
    if (!safeEqual(record.codeHash, hashOtp(code))) {
      saveDB(data);
      return "invalid";
    }
    data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
    saveDB(data);
    return "valid";
  },

  deleteOtp(email: string): void {
    const data = loadDB();
    const emailHash = sha256(email.trim().toLowerCase());
    data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
    saveDB(data);
  },

  // ── Rate limit (janela fixa) ───────────────────────
  consumeRateLimits(rules: { key: string; limit: number; windowMs: number }[]): { allowed: boolean; resetSeconds: number } {
    const data = loadDB();
    const now = Date.now();
    let resetSeconds = 0;

    // Verifica tudo antes de incrementar qualquer regra.
    let allowed = true;
    for (const rule of rules) {
      const current = data.rateLimits[rule.key];
      if (current && current.resetAt >= now && current.count >= rule.limit) {
        allowed = false;
        resetSeconds = Math.max(resetSeconds, Math.ceil((current.resetAt - now) / 1000));
      }
    }
    if (!allowed) {
      for (const [key, value] of Object.entries(data.rateLimits)) {
        if (value.resetAt < now) delete data.rateLimits[key];
      }
      saveDB(data);
      return { allowed: false, resetSeconds };
    }

    for (const rule of rules) {
      const current = data.rateLimits[rule.key];
      if (!current || current.resetAt < now) {
        data.rateLimits[rule.key] = { count: 1, resetAt: now + rule.windowMs };
        resetSeconds = Math.max(resetSeconds, Math.ceil(rule.windowMs / 1000));
        continue;
      }
      current.count += 1;
      resetSeconds = Math.max(resetSeconds, Math.ceil((current.resetAt - now) / 1000));
    }

    for (const [key, value] of Object.entries(data.rateLimits)) {
      if (value.resetAt < now) delete data.rateLimits[key];
    }
    saveDB(data);
    return { allowed: true, resetSeconds };
  },

  rateKey(scope: string, identifier: string): string {
    return `${scope}:${sha256(identifier).slice(0, 24)}`;
  },

  // ── Motoristas (CNH/CIN) ───────────────────────────
  listMotoristas(userId: string): StoredMotorista[] {
    return loadDB()
      .motoristas.filter((m) => m.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  saveMotorista(motorista: Omit<StoredMotorista, "id" | "createdAt">): StoredMotorista {
    const data = loadDB();
    const record: StoredMotorista = {
      ...motorista,
      id: randomId("moto"),
      createdAt: new Date().toISOString(),
    };
    data.motoristas.push(record);
    saveDB(data);
    return record;
  },

  deleteMotorista(userId: string, id: string): boolean {
    const data = loadDB();
    const target = data.motoristas.find((m) => m.id === id && m.userId === userId);
    if (!target) return false;
    data.motoristas = data.motoristas.filter((m) => m.id !== id);
    data.consultas = data.consultas.filter((c) => !(c.userId === userId && c.payloadHash === target.payloadHash));
    saveDB(data);
    pruneUnreferencedPhotos(referencedPhotos(data));
    return true;
  },

  // ── Veículos (CRLV-e) ──────────────────────────────
  listVeiculos(userId: string): StoredVeiculo[] {
    return loadDB()
      .veiculos.filter((v) => v.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  saveVeiculo(veiculo: Omit<StoredVeiculo, "id" | "createdAt">): StoredVeiculo {
    const data = loadDB();
    const record: StoredVeiculo = {
      ...veiculo,
      id: randomId("veic"),
      createdAt: new Date().toISOString(),
    };
    data.veiculos.push(record);
    saveDB(data);
    return record;
  },

  deleteVeiculo(userId: string, id: string): boolean {
    const data = loadDB();
    const target = data.veiculos.find((v) => v.id === id && v.userId === userId);
    if (!target) return false;
    data.veiculos = data.veiculos.filter((v) => v.id !== id);
    data.consultas = data.consultas.filter((c) => !(c.userId === userId && c.payloadHash === target.payloadHash));
    saveDB(data);
    pruneUnreferencedPhotos(referencedPhotos(data));
    return true;
  },

  // ── Check-in / portaria ────────────────────────────
  listCheckins(userId: string): StoredCheckin[] {
    return loadDB()
      .checkins.filter((c) => c.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
  },

  saveCheckin(checkin: Omit<StoredCheckin, "id" | "createdAt">): StoredCheckin {
    const data = loadDB();
    const record: StoredCheckin = {
      ...checkin,
      id: randomId("ckin"),
      createdAt: new Date().toISOString(),
    };
    data.checkins.push(record);
    saveDB(data);
    return record;
  },

  // ── Histórico de consultas (auditoria completa) ────
  listConsultas(userId: string, limit = 50): StoredConsulta[] {
    return loadDB()
      .consultas.filter((c) => c.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.min(limit, 200));
  },

  saveConsulta(consulta: Omit<StoredConsulta, "id" | "createdAt">): StoredConsulta {
    const data = loadDB();
    const record: StoredConsulta = {
      ...consulta,
      id: randomId("cons"),
      createdAt: new Date().toISOString(),
    };
    data.consultas.push(record);
    const cutoff = Date.now() - retentionDays() * 24 * 60 * 60 * 1000;
    data.consultas = data.consultas.filter((c) => new Date(c.createdAt).getTime() >= cutoff);
    const perUser = data.consultas.filter((c) => c.userId === record.userId);
    if (perUser.length > maxConsultasPerUser()) {
      const excess = new Set(
        perUser
          .slice()
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .slice(0, perUser.length - maxConsultasPerUser())
          .map((c) => c.id),
      );
      data.consultas = data.consultas.filter((c) => !excess.has(c.id));
    }
    saveDB(data);
    pruneUnreferencedPhotos(referencedPhotos(data));
    return record;
  },
};

export type {
  StoredMotorista,
  StoredVeiculo,
  StoredCheckin,
  StoredUser,
  StoredConsulta,
};
