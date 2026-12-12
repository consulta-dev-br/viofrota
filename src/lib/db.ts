import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Pool } from "pg";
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
  orgId?: string;
  expiresAt: number;
}

interface StoredOrg {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
}

type OrgRole = "admin" | "operator" | "viewer";

interface StoredMembership {
  id: string;
  orgId: string;
  userId?: string;
  /** E-mail do convite (criptografado em repouso); casa no primeiro login. */
  email: string;
  emailHash: string;
  role: OrgRole;
  createdAt: string;
}

interface StoredApiKey {
  id: string;
  orgId: string;
  name: string;
  keyHash: string;
  prefix: string;
  lastFour: string;
  scopes: string[];
  active: boolean;
  lastUsedAt?: string;
  expiresAt?: string;
  createdAt: string;
}

interface StoredRateLimit {
  count: number;
  resetAt: number;
}

interface StoredMotorista {
  id: string;
  orgId: string;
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
  orgId: string;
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
  orgId: string;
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
  orgId: string;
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
  orgId: string;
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
  orgId: string;
  userId: string;
  webhookId: string;
  event: string;
  ok: boolean;
  /** Fila durável: pending (com nextAttemptAt) -> delivered | dead (tentativas esgotadas). */
  status?: "pending" | "delivered" | "dead";
  nextAttemptAt?: string;
  /** Snapshot do destino para retry mesmo se o endpoint for editado/removido (criptografado). */
  url?: string;
  secret?: string;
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
  orgs: StoredOrg[];
  memberships: StoredMembership[];
  apiKeys: StoredApiKey[];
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
  orgs: [],
  memberships: [],
  apiKeys: [],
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
    CREATE TABLE IF NOT EXISTS state_rows (
      collection TEXT NOT NULL,
      row_key TEXT NOT NULL,
      org_id TEXT NOT NULL DEFAULT '',
      payload TEXT NOT NULL,
      PRIMARY KEY (collection, row_key)
    ) STRICT;
  `);
  applyPrivatePermissions();
  return database;
}

interface StateRow {
  collection: string;
  rowKey: string;
  orgId: string;
  payload: string;
}

const ROW_COLLECTIONS = [
  "users", "sessions", "otps", "orgs", "memberships", "apiKeys",
  "motoristas", "veiculos", "checkins", "consultas", "webhooks", "webhookDeliveries",
] as const;

function rowKeyOf(collection: string, record: Record<string, unknown>): string {
  if (collection === "sessions") return String(record.tokenHash ?? "");
  if (collection === "otps") return String(record.emailHash ?? "");
  return String(record.id ?? "");
}

function rowOrgOf(record: Record<string, unknown>): string {
  return typeof record.orgId === "string" ? record.orgId : "";
}

function writeSqliteRows(rows: StateRow[]): void {
  const database = openDatabase();
  try {
    database.exec("BEGIN IMMEDIATE");
    database.prepare("DELETE FROM state_rows").run();
    const stmt = database.prepare(
      "INSERT INTO state_rows (collection, row_key, org_id, payload) VALUES (?, ?, ?, ?)",
    );
    for (const r of rows) stmt.run(r.collection, r.rowKey, r.orgId, r.payload);
    database.exec("COMMIT");
  } catch (error) {
    try { database.exec("ROLLBACK"); } catch { /* sem transação ativa */ }
    throw error;
  } finally {
    database.close();
    applyPrivatePermissions();
  }
}

function readSqliteRows(): StateRow[] {
  if (!fs.existsSync(sqliteFile())) return [];
  const database = openDatabase();
  try {
    const rows = database
      .prepare("SELECT collection, row_key, org_id, payload FROM state_rows")
      .all() as Array<{ collection: string; row_key: string; org_id: string; payload: string }>;
    return rows.map((r) => ({ collection: r.collection, rowKey: r.row_key, orgId: r.org_id, payload: r.payload }));
  } finally {
    database.close();
    applyPrivatePermissions();
  }
}

/** Snapshot legado (app_state) pré-linhas, se existir — usado só na migração. */
function readSqliteLegacyBlob(): string | null {
  if (!fs.existsSync(sqliteFile())) return null;
  const database = openDatabase();
  try {
    const exists = database
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='app_state'")
      .get();
    if (!exists) return null;
    const row = database.prepare("SELECT payload FROM app_state WHERE id = 1").get() as
      | { payload: string }
      | undefined;
    return row?.payload ?? null;
  } finally {
    database.close();
    applyPrivatePermissions();
  }
}

function dropSqliteLegacyBlob(): void {
  if (!fs.existsSync(sqliteFile())) return;
  const database = openDatabase();
  try {
    database.exec("DROP TABLE IF EXISTS app_state");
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
  for (const mem of state.memberships) {
    mem.emailHash = sha256(mem.email.trim().toLowerCase());
    enc(mem as unknown as Record<string, unknown>, "email");
  }
  for (const w of state.webhooks) {
    const r = w as unknown as Record<string, unknown>;
    enc(r, "url"); enc(r, "secret");
  }
  for (const d of state.webhookDeliveries) {
    const r = d as unknown as Record<string, unknown>;
    enc(r, "snapshot"); enc(r, "url"); enc(r, "secret");
  }
  return JSON.stringify(state);
}

/** Descriptografa PII do snapshot; valores legados em claro são tolerados. */
function deserializeState(serialized: string): DatabaseSchema {
  const parsed = JSON.parse(serialized) as Partial<DatabaseSchema>;
  const merged: DatabaseSchema = { ...structuredClone(EMPTY), ...parsed };
  for (const key of ["users", "otps", "sessions", "motoristas", "veiculos", "checkins", "consultas", "webhooks", "webhookDeliveries", "orgs", "memberships", "apiKeys"] as const) {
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
  for (const mem of merged.memberships) {
    dec(mem as unknown as Record<string, unknown>, "email");
  }
  for (const w of merged.webhooks) {
    const r = w as unknown as Record<string, unknown>;
    dec(r, "url"); dec(r, "secret");
  }
  for (const d of merged.webhookDeliveries) {
    const r = d as unknown as Record<string, unknown>;
    dec(r, "snapshot"); dec(r, "url"); dec(r, "secret");
  }
  return merged;
}

function encryptRecord(collection: string, record: Record<string, unknown>): void {
  if (collection === "users") {
    record.emailHash = sha256(String(record.email ?? "").trim().toLowerCase());
    enc(record, "email");
  } else if (collection === "memberships") {
    record.emailHash = sha256(String(record.email ?? "").trim().toLowerCase());
    enc(record, "email");
  } else if (collection === "motoristas") {
    enc(record, "nome"); enc(record, "cpf"); enc(record, "dataNascimento"); enc(record, "documento");
  } else if (collection === "veiculos") {
    enc(record, "placa"); enc(record, "renavam"); enc(record, "chassi"); enc(record, "proprietario");
  } else if (collection === "checkins") {
    enc(record, "nome"); enc(record, "documento");
  } else if (collection === "consultas") {
    const campos = record.campos as Record<string, string>;
    for (const key of Object.keys(campos)) if (campos[key]) campos[key] = encryptString(campos[key]);
  } else if (collection === "webhooks") {
    enc(record, "url"); enc(record, "secret");
  } else if (collection === "webhookDeliveries") {
    enc(record, "snapshot"); enc(record, "url"); enc(record, "secret");
  }
}

function decryptRecord(collection: string, record: Record<string, unknown>): void {
  if (collection === "users" || collection === "memberships") dec(record, "email");
  else if (collection === "motoristas") { dec(record, "nome"); dec(record, "cpf"); dec(record, "dataNascimento"); dec(record, "documento"); }
  else if (collection === "veiculos") { dec(record, "placa"); dec(record, "renavam"); dec(record, "chassi"); dec(record, "proprietario"); }
  else if (collection === "checkins") { dec(record, "nome"); dec(record, "documento"); }
  else if (collection === "consultas") {
    const campos = record.campos as Record<string, string>;
    for (const key of Object.keys(campos)) campos[key] = decryptString(campos[key]);
  } else if (collection === "webhooks") { dec(record, "url"); dec(record, "secret"); }
  else if (collection === "webhookDeliveries") { dec(record, "snapshot"); dec(record, "url"); dec(record, "secret"); }
}

function flattenState(data: DatabaseSchema): StateRow[] {
  const rows: StateRow[] = [];
  const push = (collection: string, rowKey: string, record: unknown) => {
    const clone = structuredClone(record) as Record<string, unknown>;
    encryptRecord(collection, clone);
    rows.push({ collection, rowKey, orgId: rowOrgOf(clone), payload: JSON.stringify(clone) });
  };
  for (const c of ROW_COLLECTIONS) {
    for (const record of data[c] as unknown as Array<Record<string, unknown>>) {
      push(c, rowKeyOf(c, record), record);
    }
  }
  for (const [key, value] of Object.entries(data.rateLimits)) {
    rows.push({ collection: "rateLimits", rowKey: key, orgId: "", payload: JSON.stringify(value) });
  }
  return rows;
}

function assembleState(rows: StateRow[]): DatabaseSchema {
  const data = structuredClone(EMPTY);
  for (const row of rows) {
    const record = JSON.parse(row.payload) as Record<string, unknown>;
    if (row.collection === "rateLimits") {
      data.rateLimits[row.rowKey] = record as unknown as StoredRateLimit;
      continue;
    }
    decryptRecord(row.collection, record);
    (data[row.collection as (typeof ROW_COLLECTIONS)[number]] as unknown[]).push(record);
  }
  return data;
}

function ensurePersonalOrg(data: DatabaseSchema, user: StoredUser): StoredOrg {
  const existing = data.memberships.find(
    (m) => m.userId === user.id || m.emailHash === sha256(user.email.trim().toLowerCase()),
  );
  if (existing) {
    const org = data.orgs.find((o) => o.id === existing.orgId);
    if (org) {
      if (!existing.userId) existing.userId = user.id;
      return org;
    }
  }
  const org: StoredOrg = {
    id: randomId("org"),
    name: "Minha frota",
    createdBy: user.id,
    createdAt: new Date().toISOString(),
  };
  data.orgs.push(org);
  data.memberships.push({
    id: randomId("mem"),
    orgId: org.id,
    userId: user.id,
    email: user.email,
    emailHash: sha256(user.email.trim().toLowerCase()),
    role: "admin",
    createdAt: new Date().toISOString(),
  });
  return org;
}

function applyLegacyOrgMigration(data: DatabaseSchema): void {
  for (const user of data.users) ensurePersonalOrg(data, user);
  const orgOfUser = (userId: string): string | undefined =>
    data.memberships.find((m) => m.userId === userId)?.orgId;
  for (const m of data.motoristas) if (!m.orgId) m.orgId = orgOfUser(m.userId) ?? "";
  for (const v of data.veiculos) if (!v.orgId) v.orgId = orgOfUser(v.userId) ?? "";
  for (const c of data.checkins) if (!c.orgId) c.orgId = orgOfUser(c.userId) ?? "";
  for (const c of data.consultas) if (!c.orgId) c.orgId = orgOfUser(c.userId) ?? "";
  for (const w of data.webhooks) if (!w.orgId) w.orgId = orgOfUser(w.userId) ?? "";
  for (const d of data.webhookDeliveries) if (!d.orgId) d.orgId = orgOfUser(d.userId) ?? "";
}

let pgPool: Pool | null = null;

function postgresEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function pgLegacyTable(): string {
  const table = process.env.VIOFROTA_PG_TABLE || "viofrota_state";
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table)) throw new Error("VIOFROTA_PG_TABLE inválido");
  return table;
}

function pgRowsTable(): string {
  return `${pgLegacyTable()}_rows`;
}

function getPgPool(): Pool {
  if (!pgPool) pgPool = new Pool({ connectionString: process.env.DATABASE_URL });
  return pgPool;
}

async function ensurePgRowsTable(): Promise<void> {
  await getPgPool().query(
    `CREATE TABLE IF NOT EXISTS ${pgRowsTable()} (
       collection TEXT NOT NULL,
       row_key TEXT NOT NULL,
       org_id TEXT NOT NULL DEFAULT '',
       payload TEXT NOT NULL,
       PRIMARY KEY (collection, row_key)
     )`,
  );
}

async function readPgRows(): Promise<StateRow[]> {
  await ensurePgRowsTable();
  const { rows } = await getPgPool().query<{ collection: string; row_key: string; org_id: string; payload: string }>(
    `SELECT collection, row_key, org_id, payload FROM ${pgRowsTable()}`,
  );
  return rows.map((r) => ({ collection: r.collection, rowKey: r.row_key, orgId: r.org_id, payload: r.payload }));
}

async function writePgRows(rows: StateRow[]): Promise<void> {
  await ensurePgRowsTable();
  const client = await getPgPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM ${pgRowsTable()}`);
    for (const r of rows) {
      await client.query(
        `INSERT INTO ${pgRowsTable()} (collection, row_key, org_id, payload) VALUES ($1, $2, $3, $4)`,
        [r.collection, r.rowKey, r.orgId, r.payload],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function readPgLegacyBlob(): Promise<string | null> {
  const exists = await getPgPool().query<{ reg: string | null }>(
    "SELECT to_regclass($1) AS reg",
    [`public.${pgLegacyTable()}`],
  );
  if (!exists.rows[0]?.reg) return null;
  const { rows } = await getPgPool().query<{ payload: string }>(
    `SELECT payload FROM ${pgLegacyTable()} WHERE id = 1`,
  );
  return rows[0]?.payload ?? null;
}

async function dropPgLegacyBlob(): Promise<void> {
  await getPgPool().query(`DROP TABLE IF EXISTS ${pgLegacyTable()}`).catch(() => undefined);
}

async function readAllRows(): Promise<StateRow[]> {
  return postgresEnabled() ? readPgRows() : readSqliteRows();
}

async function writeAllRows(rows: StateRow[]): Promise<void> {
  if (postgresEnabled()) await writePgRows(rows);
  else writeSqliteRows(rows);
}

async function readLegacyBlobString(): Promise<string | null> {
  if (postgresEnabled()) return readPgLegacyBlob();
  return readSqliteLegacyBlob();
}

async function dropLegacyBlob(): Promise<void> {
  if (postgresEnabled()) await dropPgLegacyBlob();
  else dropSqliteLegacyBlob();
}

async function loadDB(): Promise<DatabaseSchema> {
  const rows = await readAllRows();
  if (rows.length) {
    const data = assembleState(rows);
    applyLegacyOrgMigration(data);
    return data;
  }

  // Migração: snapshot legado (app_state) ou db.json -> linhas por entidade.
  let legacySerialized: string | null = await readLegacyBlobString();
  let fromJsonFile = false;
  if (!legacySerialized && fs.existsSync(legacyFile())) {
    legacySerialized = fs.readFileSync(legacyFile(), "utf8");
    fromJsonFile = true;
  }
  if (legacySerialized) {
    const data = deserializeState(legacySerialized);
    applyLegacyOrgMigration(data);
    await saveDB(data);
    await dropLegacyBlob();
    if (fromJsonFile) archiveLegacyJson();
    return data;
  }
  return structuredClone(EMPTY);
}

async function saveDB(data: DatabaseSchema): Promise<void> {
  await writeAllRows(flattenState(data));
}

/** Encerra o pool (testes/limpeza). */
export async function closeDatabase(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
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
  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const normalized = email.trim().toLowerCase();
    const emailHash = sha256(normalized);
    return (await loadDB()).users.find((u) => u.emailHash === emailHash || u.email === normalized) ?? null;
  },

  async createUser(email: string): Promise<StoredUser> {
    const data = await loadDB();
    const user: StoredUser = {
      id: randomId("usr"),
      email: email.trim().toLowerCase(),
      createdAt: new Date().toISOString(),
    };
    data.users.push(user);
    await saveDB(data);
    return user;
  },

  /** Garante a organização pessoal (admin) do usuário; vincula convites por e-mail. */
  async getOrCreatePersonalOrg(user: StoredUser): Promise<StoredOrg> {
    const data = await loadDB();
    const org = ensurePersonalOrg(data, user);
    await saveDB(data);
    return org;
  },

  async listOrgsForUser(userId: string): Promise<Array<{ org: StoredOrg; role: OrgRole }>> {
    const data = await loadDB();
    const user = data.users.find((u) => u.id === userId);
    if (!user) return [];
    const emailHash = sha256(user.email.trim().toLowerCase());
    return data.memberships
      .filter((m) => m.userId === userId || m.emailHash === emailHash)
      .flatMap((m) => {
        const org = data.orgs.find((o) => o.id === m.orgId);
        return org ? [{ org, role: m.role }] : [];
      });
  },

  async getMembership(orgId: string, userId: string): Promise<StoredMembership | null> {
    const data = await loadDB();
    const user = data.users.find((u) => u.id === userId);
    const emailHash = user ? sha256(user.email.trim().toLowerCase()) : "";
    return (
      data.memberships.find(
        (m) => m.orgId === orgId && (m.userId === userId || (!!emailHash && m.emailHash === emailHash)),
      ) ?? null
    );
  },

  async createOrg(ownerId: string, ownerEmail: string, name: string): Promise<StoredOrg> {
    const data = await loadDB();
    const org: StoredOrg = {
      id: randomId("org"),
      name: name.trim().slice(0, 80) || "Minha frota",
      createdBy: ownerId,
      createdAt: new Date().toISOString(),
    };
    data.orgs.push(org);
    data.memberships.push({
      id: randomId("mem"),
      orgId: org.id,
      userId: ownerId,
      email: ownerEmail,
      emailHash: sha256(ownerEmail.trim().toLowerCase()),
      role: "admin",
      createdAt: new Date().toISOString(),
    });
    await saveDB(data);
    return org;
  },

  async addMember(orgId: string, email: string, role: OrgRole): Promise<StoredMembership> {
    const data = await loadDB();
    const normalized = email.trim().toLowerCase();
    const emailHash = sha256(normalized);
    const linkedUser = data.users.find((u) => u.email === normalized || u.emailHash === emailHash);
    const existing = data.memberships.find((m) => m.orgId === orgId && m.emailHash === emailHash);
    if (existing) {
      existing.role = role;
      if (linkedUser) existing.userId = linkedUser.id;
      await saveDB(data);
      return existing;
    }
    const record: StoredMembership = {
      id: randomId("mem"),
      orgId,
      userId: linkedUser?.id,
      email: normalized,
      emailHash,
      role,
      createdAt: new Date().toISOString(),
    };
    data.memberships.push(record);
    await saveDB(data);
    return record;
  },

  async listMembers(orgId: string): Promise<StoredMembership[]> {
    return (await loadDB())
      .memberships.filter((m) => m.orgId === orgId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  async createSession(userId: string, ttlSeconds = 7 * 24 * 60 * 60, orgId?: string): Promise<string> {
    const data = await loadDB();
    const user = data.users.find((u) => u.id === userId);
    let activeOrgId = orgId;
    if (user) {
      const personal = ensurePersonalOrg(data, user);
      if (!activeOrgId) activeOrgId = personal.id;
    }
    const token = randomToken();
    data.sessions.push({
      tokenHash: sha256(token),
      userId,
      orgId: activeOrgId,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    data.sessions = data.sessions.filter((s) => s.expiresAt > Date.now());
    await saveDB(data);
    return token;
  },

  async getUserBySessionToken(token: string): Promise<StoredUser | null> {
    const ctx = await db.getSessionContext(token);
    return ctx?.user ?? null;
  },

  async getSessionContext(token: string): Promise<{ user: StoredUser; orgId: string; role: OrgRole } | null> {
    const data = await loadDB();
    const tokenHash = sha256(token);
    const session = data.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());
    if (!session) return null;
    const user = data.users.find((u) => u.id === session.userId);
    if (!user) return null;
    ensurePersonalOrg(data, user);
    const membership =
      data.memberships.find((m) => m.orgId === session.orgId && (m.userId === user.id || m.emailHash === sha256(user.email.trim().toLowerCase()))) ??
      data.memberships.find((m) => m.userId === user.id);
    if (!membership) return null;
    return { user, orgId: membership.orgId, role: membership.role };
  },

  async setSessionOrg(token: string, orgId: string): Promise<boolean> {
    const data = await loadDB();
    const tokenHash = sha256(token);
    const session = data.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());
    if (!session) return false;
    session.orgId = orgId;
    await saveDB(data);
    return true;
  },

  async revokeSession(token: string): Promise<void> {
    const data = await loadDB();
    const tokenHash = sha256(token);
    data.sessions = data.sessions.filter((s) => s.tokenHash !== tokenHash);
    await saveDB(data);
  },

  async revokeAllSessions(userId: string): Promise<void> {
    const data = await loadDB();
    data.sessions = data.sessions.filter((s) => s.userId !== userId);
    await saveDB(data);
  },

  // ── API keys (clientes/agentes externos) ───────────
  async createApiKey(input: Omit<StoredApiKey, "id" | "createdAt" | "lastUsedAt">): Promise<StoredApiKey> {
    const data = await loadDB();
    const record: StoredApiKey = { ...input, id: randomId("key"), createdAt: new Date().toISOString() };
    data.apiKeys.push(record);
    await saveDB(data);
    return record;
  },

  async getApiKeyByHash(keyHash: string): Promise<StoredApiKey | null> {
    return (await loadDB()).apiKeys.find((k) => k.keyHash === keyHash) ?? null;
  },

  async listApiKeys(orgId: string): Promise<StoredApiKey[]> {
    return (await loadDB())
      .apiKeys.filter((k) => k.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async revokeApiKey(orgId: string, id: string): Promise<boolean> {
    const data = await loadDB();
    const key = data.apiKeys.find((k) => k.id === id && k.orgId === orgId);
    if (!key) return false;
    key.active = false;
    await saveDB(data);
    return true;
  },

  async touchApiKey(id: string): Promise<void> {
    const data = await loadDB();
    const key = data.apiKeys.find((k) => k.id === id);
    if (!key) return;
    key.lastUsedAt = new Date().toISOString();
    await saveDB(data);
  },

  // ── OTP ────────────────────────────────────────────
  async saveOtp(email: string, code: string): Promise<void> {
    const data = await loadDB();
    const emailHash = sha256(email.trim().toLowerCase());
    data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
    data.otps.push({
      emailHash,
      codeHash: hashOtp(code),
      expiresAt: Date.now() + OTP_TTL_MS,
      attempts: 0,
    });
    await saveDB(data);
  },

  async verifyOtp(email: string, code: string): Promise<"valid" | "expired" | "invalid" | "locked"> {
    const data = await loadDB();
    const emailHash = sha256(email.trim().toLowerCase());
    const record = data.otps.find((o) => o.emailHash === emailHash);
    if (!record) return "invalid";
    if (record.expiresAt < Date.now()) {
      data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
      await saveDB(data);
      return "expired";
    }
    if (record.attempts >= 5) {
      data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
      await saveDB(data);
      return "locked";
    }
    record.attempts += 1;
    if (!safeEqual(record.codeHash, hashOtp(code))) {
      await saveDB(data);
      return "invalid";
    }
    data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
    await saveDB(data);
    return "valid";
  },

  async deleteOtp(email: string): Promise<void> {
    const data = await loadDB();
    const emailHash = sha256(email.trim().toLowerCase());
    data.otps = data.otps.filter((o) => o.emailHash !== emailHash);
    await saveDB(data);
  },

  // ── Rate limit (janela fixa, transacional) ─────────
  async consumeRateLimits(rules: { key: string; limit: number; windowMs: number }[]): Promise<{ allowed: boolean; resetSeconds: number }> {
    const data = await loadDB();
    const now = Date.now();
    let resetSeconds = 0;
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
      await saveDB(data);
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
    await saveDB(data);
    return { allowed: true, resetSeconds };
  },

  rateKey(scope: string, identifier: string): string {
    return `${scope}:${sha256(identifier).slice(0, 24)}`;
  },

  // ── Motoristas (CNH/CIN) — escopo: organização ─────
  async listMotoristas(orgId: string): Promise<StoredMotorista[]> {
    return (await loadDB())
      .motoristas.filter((m) => m.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveMotorista(motorista: Omit<StoredMotorista, "id" | "createdAt">): Promise<StoredMotorista> {
    const data = await loadDB();
    const record: StoredMotorista = { ...motorista, id: randomId("moto"), createdAt: new Date().toISOString() };
    data.motoristas.push(record);
    await saveDB(data);
    return record;
  },

  async deleteMotorista(orgId: string, id: string): Promise<boolean> {
    const data = await loadDB();
    const target = data.motoristas.find((m) => m.id === id && m.orgId === orgId);
    if (!target) return false;
    data.motoristas = data.motoristas.filter((m) => m.id !== id);
    data.consultas = data.consultas.filter((c) => !(c.orgId === orgId && c.payloadHash === target.payloadHash));
    await saveDB(data);
    pruneUnreferencedPhotos(referencedPhotos(data));
    return true;
  },

  // ── Veículos (CRLV-e) — escopo: organização ────────
  async listVeiculos(orgId: string): Promise<StoredVeiculo[]> {
    return (await loadDB())
      .veiculos.filter((v) => v.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveVeiculo(veiculo: Omit<StoredVeiculo, "id" | "createdAt">): Promise<StoredVeiculo> {
    const data = await loadDB();
    const record: StoredVeiculo = { ...veiculo, id: randomId("veic"), createdAt: new Date().toISOString() };
    data.veiculos.push(record);
    await saveDB(data);
    return record;
  },

  async deleteVeiculo(orgId: string, id: string): Promise<boolean> {
    const data = await loadDB();
    const target = data.veiculos.find((v) => v.id === id && v.orgId === orgId);
    if (!target) return false;
    data.veiculos = data.veiculos.filter((v) => v.id !== id);
    data.consultas = data.consultas.filter((c) => !(c.orgId === orgId && c.payloadHash === target.payloadHash));
    await saveDB(data);
    pruneUnreferencedPhotos(referencedPhotos(data));
    return true;
  },

  // ── Check-in / portaria — escopo: organização ──────
  async listCheckins(orgId: string): Promise<StoredCheckin[]> {
    return (await loadDB())
      .checkins.filter((c) => c.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
  },

  async saveCheckin(checkin: Omit<StoredCheckin, "id" | "createdAt">): Promise<StoredCheckin> {
    const data = await loadDB();
    const record: StoredCheckin = { ...checkin, id: randomId("ckin"), createdAt: new Date().toISOString() };
    data.checkins.push(record);
    await saveDB(data);
    return record;
  },

  // ── Histórico de consultas — escopo: organização ───
  async listConsultas(orgId: string, limit = 50): Promise<StoredConsulta[]> {
    return (await loadDB())
      .consultas.filter((c) => c.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.min(limit, 200));
  },

  async saveConsulta(consulta: Omit<StoredConsulta, "id" | "createdAt">): Promise<StoredConsulta> {
    const data = await loadDB();
    const record: StoredConsulta = { ...consulta, id: randomId("cons"), createdAt: new Date().toISOString() };
    data.consultas.push(record);
    const cutoff = Date.now() - retentionDays() * 24 * 60 * 60 * 1000;
    data.consultas = data.consultas.filter((c) => new Date(c.createdAt).getTime() >= cutoff);
    const perOrg = data.consultas.filter((c) => c.orgId === record.orgId);
    if (perOrg.length > maxConsultasPerUser()) {
      const excess = new Set(
        perOrg
          .slice()
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .slice(0, perOrg.length - maxConsultasPerUser())
          .map((c) => c.id),
      );
      data.consultas = data.consultas.filter((c) => !excess.has(c.id));
    }
    await saveDB(data);
    pruneUnreferencedPhotos(referencedPhotos(data));
    return record;
  },

  // ── Webhooks de saída — escopo: organização ────────
  async listWebhooks(orgId: string): Promise<StoredWebhook[]> {
    return (await loadDB())
      .webhooks.filter((w) => w.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async createWebhook(webhook: Omit<StoredWebhook, "id" | "createdAt" | "lastStatus" | "lastDeliveredAt">): Promise<StoredWebhook> {
    const data = await loadDB();
    const record: StoredWebhook = { ...webhook, id: randomId("whk"), createdAt: new Date().toISOString() };
    data.webhooks.push(record);
    await saveDB(data);
    return record;
  },

  async setWebhookActive(orgId: string, id: string, active: boolean): Promise<boolean> {
    const data = await loadDB();
    const target = data.webhooks.find((w) => w.id === id && w.orgId === orgId);
    if (!target) return false;
    target.active = active;
    await saveDB(data);
    return true;
  },

  async deleteWebhook(orgId: string, id: string): Promise<boolean> {
    const data = await loadDB();
    const before = data.webhooks.length;
    data.webhooks = data.webhooks.filter((w) => !(w.id === id && w.orgId === orgId));
    await saveDB(data);
    return data.webhooks.length < before;
  },

  async touchWebhook(id: string, orgId: string, ok: boolean, statusCode?: number): Promise<void> {
    const data = await loadDB();
    const target = data.webhooks.find((w) => w.id === id && w.orgId === orgId);
    if (!target) return;
    target.lastDeliveredAt = new Date().toISOString();
    target.lastStatus = ok ? statusCode ?? 200 : statusCode ?? 0;
    await saveDB(data);
  },

  async saveWebhookDelivery(delivery: Omit<StoredWebhookDelivery, "createdAt">): Promise<StoredWebhookDelivery> {
    const data = await loadDB();
    const record: StoredWebhookDelivery = { ...delivery, id: delivery.id || randomId("whd"), createdAt: new Date().toISOString() };
    data.webhookDeliveries.push(record);
    if (data.webhookDeliveries.length > 1000) {
      data.webhookDeliveries = data.webhookDeliveries.slice(-1000);
    }
    await saveDB(data);
    return record;
  },

  async updateWebhookDelivery(
    orgId: string,
    id: string,
    patch: Partial<Pick<StoredWebhookDelivery, "status" | "ok" | "statusCode" | "attempts" | "error" | "nextAttemptAt">>,
  ): Promise<boolean> {
    const data = await loadDB();
    const record = data.webhookDeliveries.find((d) => d.id === id && d.orgId === orgId);
    if (!record) return false;
    Object.assign(record, patch);
    await saveDB(data);
    return true;
  },

  async listPendingWebhookDeliveries(orgId: string, nowIso: string): Promise<StoredWebhookDelivery[]> {
    return (await loadDB())
      .webhookDeliveries.filter(
        (d) =>
          d.orgId === orgId &&
          (d.status === "pending" || (!d.status && !d.ok)) &&
          (!d.nextAttemptAt || d.nextAttemptAt <= nowIso),
      )
      .slice(0, 20);
  },

  async listWebhookDeliveries(orgId: string, limit = 30): Promise<StoredWebhookDelivery[]> {
    return (await loadDB())
      .webhookDeliveries.filter((d) => d.orgId === orgId)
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
  StoredOrg,
  StoredMembership,
  StoredApiKey,
  OrgRole,
};
