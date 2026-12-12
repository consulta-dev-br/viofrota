import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashOtp, randomId, randomToken, safeEqual, sha256 } from "./security";
import { decryptString, encryptString, isEncrypted } from "./encryption";
import { pruneUnreferencedPhotos } from "./photos";

/**
 * Persistência em SQLite (node:sqlite, WAL) com PII criptografada em repouso
 * (AES-256-GCM, ver encryption.ts). Um único registro app_state guarda o
 * snapshot serializado — suficiente para o porte do viofrota e com escrita
 * transacional (BEGIN IMMEDIATE) segura entre processos no mesmo disco.
 * Migração automática: se houver db.json legado e nenhum SQLite, o legado é
 * lido, gravado no SQLite e arquivado como db.json.migrated (0600).
 */

interface StoredUser {
  id: string;
  email: string;
  emailHash?: string;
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

interface StoredWebhook {
  id: string;
  userId: string;
  name: string;
  url: string;
  secret: string;
  events: string[];
  includePhoto: boolean;
  active: boolean;
  lastStatus?: number;
  lastDeliveredAt?: string;
  createdAt: string;
}

interface StoredWebhookDelivery {
  id: string;
  userId: string;
  webhookId: string;
  event: string;
  ok: boolean;
  statusCode?: number;
  attempts: number;
  error?: string;
  /** JSON cru enviado (criptografado em repouso). */
  snapshot: string;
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
  webhooks: StoredWebhook[];
  webhookDeliveries: StoredWebhookDelivery[];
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
  webhooks: [],
  webhookDeliveries: [],
};

function dataDir(): string {
  return process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), ".data");
}

function sqliteFile(): string {
  return path.join(dataDir(), "db.sqlite");
}

function legacyFile(): string {
  return path.join(dataDir(), "db.json");
}

function ensureDataDir(): void {
  fs.mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dataDir(), 0o700); } catch { /* permissões do SO */ }
}

function applyPrivatePermissions(): void {
  for (const file of [sqliteFile(), `${sqliteFile()}-wal`, `${sqliteFile()}-shm`]) {
    if (fs.existsSync(file)) {
      try { fs.chmodSync(file, 0o600); } catch { /* terceiro */ }
    }
  }
}

function openDatabase(): DatabaseSync {
  ensureDataDir();
  const database = new DatabaseSync(sqliteFile(), {
    enableForeignKeyConstraints: true,
    enableDoubleQuotedStringLiterals: false,
  });
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) STRICT;
  `);
  applyPrivatePermissions();
  return database;
}

function writeSnapshot(serialized: string): void {
  const database = openDatabase();
  try {
    database.exec("BEGIN IMMEDIATE");
    database.prepare(`
      INSERT INTO app_state (id, payload, updated_at)
      VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).run(serialized, new Date().toISOString());
    database.exec("COMMIT");
  } catch (error) {
    try { database.exec("ROLLBACK"); } catch { /* sem transação ativa */ }
    throw error;
  } finally {
    database.close();
    applyPrivatePermissions();
  }
}

function readSnapshot(): string | null {
  if (!fs.existsSync(sqliteFile())) return null;
  const database = openDatabase();
  try {
    const row = database.prepare("SELECT payload FROM app_state WHERE id = 1").get() as
      | { payload: string }
      | undefined;
    return row?.payload ?? null;
  } finally {
    database.close();
    applyPrivatePermissions();
  }
}

function archiveLegacyJson(): void {
  const legacy = legacyFile();
  if (!fs.existsSync(legacy)) return;
  const archived = `${legacy}.migrated`;
  fs.copyFileSync(legacy, archived);
  try { fs.chmodSync(archived, 0o600); } catch { /* permissões do SO */ }
  fs.unlinkSync(legacy);
}

function enc(obj: Record<string, unknown>, key: string): void {
  const value = obj[key];
  if (typeof value === "string" && value && !isEncrypted(value)) obj[key] = encryptString(value);
}

function dec(obj: Record<string, unknown>, key: string): void {
  const value = obj[key];
  if (typeof value === "string" && value) obj[key] = decryptString(value);
}

/** Criptografa os campos de PII antes de gravar o snapshot. */
function serializeState(data: DatabaseSchema): string {
  const state = structuredClone(data);
  for (const u of state.users) {
    u.emailHash = sha256(u.email.trim().toLowerCase());
    enc(u as unknown as Record<string, unknown>, "email");
  }
  for (const m of state.motoristas) {
    const r = m as unknown as Record<string, unknown>;
    enc(r, "nome"); enc(r, "cpf"); enc(r, "dataNascimento"); enc(r, "documento");
  }
  for (const v of state.veiculos) {
    const r = v as unknown as Record<string, unknown>;
    enc(r, "placa"); enc(r, "renavam"); enc(r, "chassi"); enc(r, "proprietario");
  }
  for (const c of state.checkins) {
    const r = c as unknown as Record<string, unknown>;
    enc(r, "nome"); enc(r, "documento");
  }
  for (const c of state.consultas) {
    for (const key of Object.keys(c.campos)) {
      if (c.campos[key]) c.campos[key] = encryptString(c.campos[key]);
    }
  }
  for (const w of state.webhooks) {
    const r = w as unknown as Record<string, unknown>;
    enc(r, "url"); enc(r, "secret");
  }
  for (const d of state.webhookDeliveries) {
    enc(d as unknown as Record<string, unknown>, "snapshot");
  }
  return JSON.stringify(state);
}

/** Descriptografa PII do snapshot; valores legados em claro são tolerados. */
function deserializeState(serialized: string): DatabaseSchema {
  const parsed = JSON.parse(serialized) as Partial<DatabaseSchema>;
  const merged: DatabaseSchema = { ...structuredClone(EMPTY), ...parsed };
  for (const key of ["users", "otps", "sessions", "motoristas", "veiculos", "checkins", "consultas", "webhooks", "webhookDeliveries"] as const) {
    if (!Array.isArray(merged[key])) throw new Error(`Banco inválido: coleção ${key} ausente`);
  }
  if (!merged.rateLimits || typeof merged.rateLimits !== "object" || Array.isArray(merged.rateLimits)) {
    throw new Error("Banco inválido: rateLimits ausente");
  }
  for (const u of merged.users) dec(u as unknown as Record<string, unknown>, "email");
  for (const m of merged.motoristas) {
    const r = m as unknown as Record<string, unknown>;
    dec(r, "nome"); dec(r, "cpf"); dec(r, "dataNascimento"); dec(r, "documento");
  }
  for (const v of merged.veiculos) {
    const r = v as unknown as Record<string, unknown>;
    dec(r, "placa"); dec(r, "renavam"); dec(r, "chassi"); dec(r, "proprietario");
  }
  for (const c of merged.checkins) {
    const r = c as unknown as Record<string, unknown>;
    dec(r, "nome"); dec(r, "documento");
  }
  for (const c of merged.consultas) {
    for (const key of Object.keys(c.campos)) c.campos[key] = decryptString(c.campos[key]);
  }
  for (const w of merged.webhooks) {
    const r = w as unknown as Record<string, unknown>;
    dec(r, "url"); dec(r, "secret");
  }
  for (const d of merged.webhookDeliveries) {
    dec(d as unknown as Record<string, unknown>, "snapshot");
  }
  return merged;
}

function loadDB(): DatabaseSchema {
  const snapshot = readSnapshot();
  if (snapshot !== null) return deserializeState(snapshot);

  if (fs.existsSync(legacyFile())) {
    // Corrupção NÃO vira "banco vazio": falhar fechado preserva o arquivo.
    const legacy = deserializeState(fs.readFileSync(legacyFile(), "utf8"));
    writeSnapshot(serializeState(legacy));
    archiveLegacyJson();
    return legacy;
  }
  return structuredClone(EMPTY);
}

function saveDB(data: DatabaseSchema): void {
  writeSnapshot(serializeState(data));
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
    const emailHash = sha256(normalized);
    return loadDB().users.find((u) => u.emailHash === emailHash || u.email === normalized) ?? null;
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

  // ── Webhooks de saída ──────────────────────────────
  listWebhooks(userId: string): StoredWebhook[] {
    return loadDB()
      .webhooks.filter((w) => w.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  createWebhook(webhook: Omit<StoredWebhook, "id" | "createdAt" | "lastStatus" | "lastDeliveredAt">): StoredWebhook {
    const data = loadDB();
    const record: StoredWebhook = {
      ...webhook,
      id: randomId("whk"),
      createdAt: new Date().toISOString(),
    };
    data.webhooks.push(record);
    saveDB(data);
    return record;
  },

  setWebhookActive(userId: string, id: string, active: boolean): boolean {
    const data = loadDB();
    const target = data.webhooks.find((w) => w.id === id && w.userId === userId);
    if (!target) return false;
    target.active = active;
    saveDB(data);
    return true;
  },

  deleteWebhook(userId: string, id: string): boolean {
    const data = loadDB();
    const before = data.webhooks.length;
    data.webhooks = data.webhooks.filter((w) => !(w.id === id && w.userId === userId));
    saveDB(data);
    return data.webhooks.length < before;
  },

  touchWebhook(id: string, userId: string, ok: boolean, statusCode?: number): void {
    const data = loadDB();
    const target = data.webhooks.find((w) => w.id === id && w.userId === userId);
    if (!target) return;
    target.lastDeliveredAt = new Date().toISOString();
    target.lastStatus = ok ? statusCode ?? 200 : statusCode ?? 0;
    saveDB(data);
  },

  saveWebhookDelivery(delivery: Omit<StoredWebhookDelivery, "id" | "createdAt">): StoredWebhookDelivery {
    const data = loadDB();
    const record: StoredWebhookDelivery = {
      ...delivery,
      id: randomId("whd"),
      createdAt: new Date().toISOString(),
    };
    data.webhookDeliveries.push(record);
    if (data.webhookDeliveries.length > 1000) {
      data.webhookDeliveries = data.webhookDeliveries.slice(-1000);
    }
    saveDB(data);
    return record;
  },

  listWebhookDeliveries(userId: string, limit = 30): StoredWebhookDelivery[] {
    return loadDB()
      .webhookDeliveries.filter((d) => d.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.min(limit, 100));
  },
};

export type {
  StoredMotorista,
  StoredVeiculo,
  StoredCheckin,
  StoredUser,
  StoredConsulta,
  StoredWebhook,
  StoredWebhookDelivery,
};
