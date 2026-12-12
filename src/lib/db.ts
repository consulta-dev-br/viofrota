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
  phone?: string;
  photoFile?: string;
  templateName?: string;
  createdAt: string;
}

interface StoredVeiculo {
  id: string;
  orgId: string;
  userId: string;
  placa: string;
  /** Gestão de frota (RF02): status operacional, tanque, medição, filial/centro de custo. */
  status?: string;
  tankCapacityL?: number | null;
  odometerKm?: number;
  fuelType?: string;
  branch?: string;
  costCenter?: string;
  motoristaId?: string;
  cep?: string;
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  cityCode?: string;
  engineHours?: number;
  requiredCategory?: string;
  baseLat?: number;
  baseLng?: number;
  recallStatus?: string;
  recallMatches?: number;
  recallCheckedAt?: string;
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

interface StoredFuelEntry {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  driverId?: string;
  station?: string;
  fuelType: string;
  liters: number;
  totalCents: number;
  fullTank: boolean;
  odometerKm: number;
  occurredAt: string;
  externalId?: string;
  hasReceipt?: boolean;
  feeCents?: number;
  receiptTotalCents?: number | null;
  source: string;
  createdAt: string;
}

interface StoredExpense {
  id: string;
  orgId: string;
  userId: string;
  category: string;
  description: string;
  amountCents: number;
  supplier?: string;
  vehicleId?: string;
  costCenter?: string;
  competence: string;
  status: string;
  allocationsCents?: number[];
  externalId?: string;
  hasReceipt?: boolean;
  createdAt: string;
}

interface StoredFleetDocument {
  id: string;
  orgId: string;
  userId: string;
  kind: string;
  title: string;
  holderType: "vehicle" | "driver";
  holderId: string;
  validUntil: string;
  responsible?: string;
  createdAt: string;
}

interface StoredMaintenancePlan {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  name: string;
  intervalKm?: number | null;
  intervalHours?: number | null;
  lastServiceHours?: number | null;
  intervalDays?: number | null;
  lastServiceKm?: number | null;
  lastServiceAt?: string | null;
  createdAt: string;
}

interface StoredWorkOrder {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  planId?: string;
  title: string;
  status: string;
  budgetCents?: number | null;
  actualCostCents?: number | null;
  kind?: string;
  component?: string;
  hasReceipt?: boolean;
  odometerKm?: number | null;
  dueAt?: string;
  openedAt: string;
  closedAt?: string | null;
  createdAt: string;
}

interface StoredOccurrence {
  id: string;
  orgId: string;
  userId: string;
  title: string;
  description?: string;
  category: string;
  severity: string;
  status: string;
  vehicleId?: string;
  assigneeUserId?: string;
  dueAt?: string;
  dedupKey?: string;
  evidence?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredReservation {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  purpose?: string;
  startAt: string;
  endAt: string;
  status: string;
  createdAt: string;
}

interface StoredAutomation {
  id: string;
  orgId: string;
  userId: string;
  templateId: string;
  name: string;
  status: string;
  version: number;
  scopeType: string;
  scopeVehicleId?: string;
  conditionsJson: string;
  actionsJson: string;
  cooldownHours: number;
  escalationHours?: number;
  approvalTokenHash?: string;
  approvalExpiresAt?: string;
  approvalParamsHash?: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredAutomationRun {
  id: string;
  orgId: string;
  automationId: string;
  vehicleId?: string;
  result: string;
  dryRun: boolean;
  evidence: string;
  createdAt: string;
}

interface StoredTire {
  id: string;
  orgId: string;
  userId: string;
  vehicleId?: string;
  serial: string;
  brand?: string;
  size?: string;
  position?: string;
  status: string;
  mountedAtKm?: number | null;
  treadDepthMm?: number | null;
  pressurePsi?: number | null;
  recapCount: number;
  costCents?: number | null;
  createdAt: string;
}

interface StoredTireMovement {
  id: string;
  orgId: string;
  userId: string;
  tireId: string;
  vehicleId?: string;
  type: string;
  odometerKm?: number | null;
  treadDepthMm?: number | null;
  pressurePsi?: number | null;
  reason?: string;
  occurredAt: string;
  createdAt: string;
}

interface StoredInventoryItem {
  id: string;
  orgId: string;
  userId: string;
  name: string;
  sku: string;
  quantity: number;
  minQuantity: number;
  unitCostCents: number;
  location?: string;
  createdAt: string;
}

interface StoredStockMovement {
  id: string;
  orgId: string;
  userId: string;
  itemId: string;
  type: string;
  quantityDelta: number;
  reason?: string;
  workOrderId?: string;
  createdAt: string;
}

interface StoredViolation {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  driverId?: string;
  authority: string;
  occurredAt: string;
  location?: string;
  amountCents: number;
  deadlineIndication?: string;
  deadlineAppeal?: string;
  deadlinePayment?: string;
  status: string;
  externalId?: string;
  createdAt: string;
}

interface StoredIncident {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  occurredAt: string;
  description: string;
  kind: string;
  status: string;
  insurer?: string;
  franchiseCents?: number | null;
  unavailableUntil?: string;
  createdAt: string;
}

interface StoredTrip {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  driverId?: string;
  origin: string;
  destination: string;
  purpose?: string;
  costCenter?: string;
  startedAt: string;
  endedAt?: string | null;
  kmStart: number;
  kmEnd?: number | null;
  status: string;
  createdAt: string;
}

interface StoredChecklistEntry {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  templateName: string;
  version: number;
  answersJson: string;
  criticalFailures: number;
  photoFile?: string;
  createdAt: string;
}

interface StoredTelemetryEvent {
  id: string;
  orgId: string;
  userId: string;
  vehicleId: string;
  deviceId: string;
  occurredAt: string;
  receivedAt: string;
  lat: number;
  lng: number;
  speedKmh?: number | null;
  ignition?: boolean | null;
  odometerKm?: number | null;
  diagnosticCode?: string;
  externalId?: string;
  createdAt: string;
}

interface StoredWhatsappMessage {
  id: string;
  orgId: string;
  fromNumber: string;
  direction: "in" | "out";
  text: string;
  messageId?: string;
  status: string;
  createdAt: string;
}

interface StoredWhatsappSession {
  id: string;
  orgId: string;
  phone: string;
  vehicleId?: string;
  pendingJson: string;
  updatedAt: string;
}

interface StoredSubscription {
  id: string;
  orgId: string;
  plan: string;
  periodStart: string;
  periodEnd: string;
  pricePerVehicleCents: number;
  activeVehicles: number;
  amountCents: number;
  status: string;
  createdAt: string;
}

interface StoredBillingEntry {
  id: string;
  orgId: string;
  userId: string;
  subscriptionId: string;
  type: string;
  amountCents: number;
  occurredAt: string;
  externalRef?: string;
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
  fuelEntries: StoredFuelEntry[];
  expenses: StoredExpense[];
  fleetDocuments: StoredFleetDocument[];
  maintenancePlans: StoredMaintenancePlan[];
  workOrders: StoredWorkOrder[];
  occurrences: StoredOccurrence[];
  reservations: StoredReservation[];
  automations: StoredAutomation[];
  automationRuns: StoredAutomationRun[];
  tires: StoredTire[];
  tireMovements: StoredTireMovement[];
  inventoryItems: StoredInventoryItem[];
  stockMovements: StoredStockMovement[];
  violations: StoredViolation[];
  incidents: StoredIncident[];
  trips: StoredTrip[];
  checklistEntries: StoredChecklistEntry[];
  telemetryEvents: StoredTelemetryEvent[];
  whatsappMessages: StoredWhatsappMessage[];
  whatsappSessions: StoredWhatsappSession[];
  subscriptions: StoredSubscription[];
  billingEntries: StoredBillingEntry[];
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
  fuelEntries: [],
  expenses: [],
  fleetDocuments: [],
  maintenancePlans: [],
  workOrders: [],
  occurrences: [],
  reservations: [],
  automations: [],
  automationRuns: [],
  tires: [],
  tireMovements: [],
  inventoryItems: [],
  stockMovements: [],
  violations: [],
  incidents: [],
  trips: [],
  checklistEntries: [],
  telemetryEvents: [],
  whatsappMessages: [],
  whatsappSessions: [],
  subscriptions: [],
  billingEntries: [],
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
  "fuelEntries", "expenses", "fleetDocuments", "maintenancePlans", "workOrders",
  "occurrences", "reservations", "automations", "automationRuns",
  "tires", "tireMovements", "inventoryItems", "stockMovements",
  "violations", "incidents", "trips", "checklistEntries",
  "telemetryEvents", "whatsappMessages", "whatsappSessions", "subscriptions", "billingEntries",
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

/** Descriptografa PII do snapshot; valores legados em claro são tolerados. */
function deserializeState(serialized: string): DatabaseSchema {
  const parsed = JSON.parse(serialized) as Partial<DatabaseSchema>;
  const merged: DatabaseSchema = { ...structuredClone(EMPTY), ...parsed };
  for (const key of ["users", "otps", "sessions", "motoristas", "veiculos", "checkins", "consultas", "webhooks", "webhookDeliveries", "orgs", "memberships", "apiKeys", "fuelEntries", "expenses", "fleetDocuments", "maintenancePlans", "workOrders", "occurrences", "reservations", "automations", "automationRuns", "tires", "tireMovements", "inventoryItems", "stockMovements", "violations", "incidents", "trips", "checklistEntries", "telemetryEvents", "whatsappMessages", "whatsappSessions", "subscriptions", "billingEntries"] as const) {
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
  for (const o of merged.occurrences ?? []) {
    dec(o as unknown as Record<string, unknown>, "title");
    dec(o as unknown as Record<string, unknown>, "description");
  }
  for (const e of merged.expenses ?? []) {
    dec(e as unknown as Record<string, unknown>, "description");
    dec(e as unknown as Record<string, unknown>, "supplier");
  }
  for (const d of merged.fleetDocuments ?? []) {
    dec(d as unknown as Record<string, unknown>, "title");
  }
  for (const o of merged.incidents ?? []) dec(o as unknown as Record<string, unknown>, "description");
  for (const v of merged.violations ?? []) dec(v as unknown as Record<string, unknown>, "location");
  for (const tr of merged.trips ?? []) {
    dec(tr as unknown as Record<string, unknown>, "origin");
    dec(tr as unknown as Record<string, unknown>, "destination");
    dec(tr as unknown as Record<string, unknown>, "purpose");
  }
  for (const m of merged.whatsappMessages ?? []) dec(m as unknown as Record<string, unknown>, "text");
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
    enc(record, "nome"); enc(record, "cpf"); enc(record, "dataNascimento"); enc(record, "documento"); enc(record, "phone");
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
  } else if (collection === "expenses") {
    enc(record, "description"); enc(record, "supplier");
  } else if (collection === "fleetDocuments") {
    enc(record, "title");
  } else if (collection === "occurrences") {
    enc(record, "title"); enc(record, "description");
  } else if (collection === "reservations") {
    enc(record, "purpose");
  } else if (collection === "incidents") {
    enc(record, "description");
  } else if (collection === "violations") {
    enc(record, "location");
  } else if (collection === "trips") {
    enc(record, "origin"); enc(record, "destination"); enc(record, "purpose");
  } else if (collection === "whatsappMessages") {
    enc(record, "text");
  }
}

function decryptRecord(collection: string, record: Record<string, unknown>): void {
  if (collection === "users" || collection === "memberships") dec(record, "email");
  else if (collection === "motoristas") { dec(record, "nome"); dec(record, "cpf"); dec(record, "dataNascimento"); dec(record, "documento"); dec(record, "phone"); }
  else if (collection === "veiculos") { dec(record, "placa"); dec(record, "renavam"); dec(record, "chassi"); dec(record, "proprietario"); }
  else if (collection === "checkins") { dec(record, "nome"); dec(record, "documento"); }
  else if (collection === "consultas") {
    const campos = record.campos as Record<string, string>;
    for (const key of Object.keys(campos)) campos[key] = decryptString(campos[key]);
  } else if (collection === "webhooks") { dec(record, "url"); dec(record, "secret"); }
  else if (collection === "webhookDeliveries") { dec(record, "snapshot"); dec(record, "url"); dec(record, "secret"); }
  else if (collection === "expenses") { dec(record, "description"); dec(record, "supplier"); }
  else if (collection === "fleetDocuments") { dec(record, "title"); }
  else if (collection === "occurrences") { dec(record, "title"); dec(record, "description"); }
  else if (collection === "reservations") { dec(record, "purpose"); }
  else if (collection === "incidents") { dec(record, "description"); }
  else if (collection === "violations") { dec(record, "location"); }
  else if (collection === "trips") { dec(record, "origin"); dec(record, "destination"); dec(record, "purpose"); }
  else if (collection === "whatsappMessages") { dec(record, "text"); }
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

  // ── Frota: veículos (registro manual + ficha) ───────
  async getVeiculo(orgId: string, id: string): Promise<StoredVeiculo | null> {
    return (await loadDB()).veiculos.find((v) => v.id === id && v.orgId === orgId) ?? null;
  },

  async findVeiculoByPlaca(orgId: string, placa: string): Promise<StoredVeiculo | null> {
    const wanted = placa.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    return (
      (await loadDB()).veiculos.find(
        (v) => v.orgId === orgId && v.placa.replace(/[^A-Za-z0-9]/g, "").toUpperCase() === wanted,
      ) ?? null
    );
  },

  async updateVeiculo(
    orgId: string,
    id: string,
    patch: Partial<Omit<StoredVeiculo, "id" | "orgId" | "createdAt">>,
  ): Promise<StoredVeiculo | null> {
    const data = await loadDB();
    const target = data.veiculos.find((v) => v.id === id && v.orgId === orgId);
    if (!target) return null;
    Object.assign(target, patch);
    await saveDB(data);
    return target;
  },

  // ── Abastecimento ────────────────────────────────────
  async listFuelEntries(orgId: string, vehicleId?: string): Promise<StoredFuelEntry[]> {
    return (await loadDB())
      .fuelEntries.filter((f) => f.orgId === orgId && (!vehicleId || f.vehicleId === vehicleId))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  },

  async saveFuelEntry(entry: Omit<StoredFuelEntry, "id" | "createdAt">): Promise<StoredFuelEntry> {
    const data = await loadDB();
    const record: StoredFuelEntry = { ...entry, id: randomId("fuel"), createdAt: new Date().toISOString() };
    data.fuelEntries.push(record);
    await saveDB(data);
    return record;
  },

  async findFuelEntryByExternalId(orgId: string, externalId: string): Promise<StoredFuelEntry | null> {
    return (await loadDB()).fuelEntries.find((f) => f.orgId === orgId && f.externalId === externalId) ?? null;
  },

  // ── Financeiro: despesas ─────────────────────────────
  async listExpenses(orgId: string): Promise<StoredExpense[]> {
    return (await loadDB())
      .expenses.filter((e) => e.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveExpense(expense: Omit<StoredExpense, "id" | "createdAt">): Promise<StoredExpense> {
    const data = await loadDB();
    const record: StoredExpense = { ...expense, id: randomId("exp"), createdAt: new Date().toISOString() };
    data.expenses.push(record);
    await saveDB(data);
    return record;
  },

  async updateExpenseStatus(orgId: string, id: string, status: string): Promise<StoredExpense | null> {
    const data = await loadDB();
    const target = data.expenses.find((e) => e.id === id && e.orgId === orgId);
    if (!target) return null;
    target.status = status;
    await saveDB(data);
    return target;
  },

  // ── Documentos da frota ──────────────────────────────
  async listFleetDocuments(orgId: string): Promise<StoredFleetDocument[]> {
    return (await loadDB())
      .fleetDocuments.filter((d) => d.orgId === orgId)
      .sort((a, b) => a.validUntil.localeCompare(b.validUntil));
  },

  async saveFleetDocument(doc: Omit<StoredFleetDocument, "id" | "createdAt">): Promise<StoredFleetDocument> {
    const data = await loadDB();
    const record: StoredFleetDocument = { ...doc, id: randomId("docf"), createdAt: new Date().toISOString() };
    data.fleetDocuments.push(record);
    await saveDB(data);
    return record;
  },

  async deleteFleetDocument(orgId: string, id: string): Promise<boolean> {
    const data = await loadDB();
    const before = data.fleetDocuments.length;
    data.fleetDocuments = data.fleetDocuments.filter((d) => !(d.id === id && d.orgId === orgId));
    await saveDB(data);
    return data.fleetDocuments.length < before;
  },

  // ── Manutenção: planos e OS ──────────────────────────
  async listMaintenancePlans(orgId: string): Promise<StoredMaintenancePlan[]> {
    return (await loadDB()).maintenancePlans.filter((p) => p.orgId === orgId);
  },

  async saveMaintenancePlan(plan: Omit<StoredMaintenancePlan, "id" | "createdAt">): Promise<StoredMaintenancePlan> {
    const data = await loadDB();
    const record: StoredMaintenancePlan = { ...plan, id: randomId("plan"), createdAt: new Date().toISOString() };
    data.maintenancePlans.push(record);
    await saveDB(data);
    return record;
  },

  async listWorkOrders(orgId: string): Promise<StoredWorkOrder[]> {
    return (await loadDB())
      .workOrders.filter((w) => w.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveWorkOrder(wo: Omit<StoredWorkOrder, "id" | "createdAt">): Promise<StoredWorkOrder> {
    const data = await loadDB();
    const record: StoredWorkOrder = { ...wo, id: randomId("os"), createdAt: new Date().toISOString() };
    data.workOrders.push(record);
    await saveDB(data);
    return record;
  },

  async updateWorkOrder(
    orgId: string,
    id: string,
    patch: Partial<Pick<StoredWorkOrder, "status" | "budgetCents" | "closedAt" | "title" | "odometerKm">>,
  ): Promise<StoredWorkOrder | null> {
    const data = await loadDB();
    const target = data.workOrders.find((w) => w.id === id && w.orgId === orgId);
    if (!target) return null;
    Object.assign(target, patch);
    await saveDB(data);
    return target;
  },

  // ── Central de ocorrências ───────────────────────────
  async listOccurrences(orgId: string): Promise<StoredOccurrence[]> {
    return (await loadDB())
      .occurrences.filter((o) => o.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveOccurrence(occ: Omit<StoredOccurrence, "id" | "createdAt" | "updatedAt">): Promise<StoredOccurrence> {
    const data = await loadDB();
    const now = new Date().toISOString();
    const record: StoredOccurrence = { ...occ, id: randomId("occ"), createdAt: now, updatedAt: now };
    data.occurrences.push(record);
    await saveDB(data);
    return record;
  },

  async updateOccurrence(
    orgId: string,
    id: string,
    patch: Partial<Pick<StoredOccurrence, "status" | "assigneeUserId" | "dueAt" | "evidence" | "severity">>,
  ): Promise<StoredOccurrence | null> {
    const data = await loadDB();
    const target = data.occurrences.find((o) => o.id === id && o.orgId === orgId);
    if (!target) return null;
    Object.assign(target, patch, { updatedAt: new Date().toISOString() });
    await saveDB(data);
    return target;
  },

  // ── Reservas ─────────────────────────────────────────
  async listReservations(orgId: string): Promise<StoredReservation[]> {
    return (await loadDB())
      .reservations.filter((r) => r.orgId === orgId)
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
  },

  async saveReservation(res: Omit<StoredReservation, "id" | "createdAt">): Promise<StoredReservation> {
    const data = await loadDB();
    const record: StoredReservation = { ...res, id: randomId("res"), createdAt: new Date().toISOString() };
    data.reservations.push(record);
    await saveDB(data);
    return record;
  },

  async updateReservationStatus(orgId: string, id: string, status: string): Promise<StoredReservation | null> {
    const data = await loadDB();
    const target = data.reservations.find((r) => r.id === id && r.orgId === orgId);
    if (!target) return null;
    target.status = status;
    await saveDB(data);
    return target;
  },

  // ── Automações e execuções ───────────────────────────
  async listAutomations(orgId: string): Promise<StoredAutomation[]> {
    return (await loadDB())
      .automations.filter((a) => a.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getAutomation(orgId: string, id: string): Promise<StoredAutomation | null> {
    return (await loadDB()).automations.find((a) => a.id === id && a.orgId === orgId) ?? null;
  },

  async saveAutomation(auto: Omit<StoredAutomation, "id" | "createdAt" | "updatedAt">): Promise<StoredAutomation> {
    const data = await loadDB();
    const now = new Date().toISOString();
    const record: StoredAutomation = { ...auto, id: randomId("auto"), createdAt: now, updatedAt: now };
    data.automations.push(record);
    await saveDB(data);
    return record;
  },

  async updateAutomation(
    orgId: string,
    id: string,
    patch: Partial<Omit<StoredAutomation, "id" | "orgId" | "createdAt">>,
  ): Promise<StoredAutomation | null> {
    const data = await loadDB();
    const target = data.automations.find((a) => a.id === id && a.orgId === orgId);
    if (!target) return null;
    Object.assign(target, patch, { updatedAt: new Date().toISOString() });
    await saveDB(data);
    return target;
  },

  async saveAutomationRun(run: Omit<StoredAutomationRun, "id" | "createdAt">): Promise<StoredAutomationRun> {
    const data = await loadDB();
    const record: StoredAutomationRun = { ...run, id: randomId("run"), createdAt: new Date().toISOString() };
    data.automationRuns.push(record);
    if (data.automationRuns.length > 2000) data.automationRuns = data.automationRuns.slice(-2000);
    await saveDB(data);
    return record;
  },

  async listAutomationRuns(orgId: string, automationId?: string, limit = 30): Promise<StoredAutomationRun[]> {
    return (await loadDB())
      .automationRuns.filter((r) => r.orgId === orgId && (!automationId || r.automationId === automationId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  },

  // ── Pneus ────────────────────────────────────────────
  async listTires(orgId: string): Promise<StoredTire[]> {
    return (await loadDB()).tires.filter((x) => x.orgId === orgId);
  },

  async saveTire(tire: Omit<StoredTire, "id" | "createdAt">): Promise<StoredTire> {
    const data = await loadDB();
    const record: StoredTire = { ...tire, id: randomId("tire"), createdAt: new Date().toISOString() };
    data.tires.push(record);
    await saveDB(data);
    return record;
  },

  async updateTire(orgId: string, id: string, patch: Partial<Omit<StoredTire, "id" | "orgId" | "createdAt">>): Promise<StoredTire | null> {
    const data = await loadDB();
    const target = data.tires.find((x) => x.id === id && x.orgId === orgId);
    if (!target) return null;
    Object.assign(target, patch);
    await saveDB(data);
    return target;
  },

  async listTireMovements(orgId: string, tireId?: string): Promise<StoredTireMovement[]> {
    return (await loadDB())
      .tireMovements.filter((m) => m.orgId === orgId && (!tireId || m.tireId === tireId))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  },

  async saveTireMovement(mv: Omit<StoredTireMovement, "id" | "createdAt">): Promise<StoredTireMovement> {
    const data = await loadDB();
    const record: StoredTireMovement = { ...mv, id: randomId("tmv"), createdAt: new Date().toISOString() };
    data.tireMovements.push(record);
    await saveDB(data);
    return record;
  },

  // ── Estoque ──────────────────────────────────────────
  async listInventoryItems(orgId: string): Promise<StoredInventoryItem[]> {
    return (await loadDB()).inventoryItems.filter((i) => i.orgId === orgId);
  },

  async getInventoryItem(orgId: string, id: string): Promise<StoredInventoryItem | null> {
    return (await loadDB()).inventoryItems.find((i) => i.id === id && i.orgId === orgId) ?? null;
  },

  async findInventoryBySku(orgId: string, sku: string): Promise<StoredInventoryItem | null> {
    return (await loadDB()).inventoryItems.find((i) => i.orgId === orgId && i.sku === sku) ?? null;
  },

  async saveInventoryItem(item: Omit<StoredInventoryItem, "id" | "createdAt">): Promise<StoredInventoryItem> {
    const data = await loadDB();
    const record: StoredInventoryItem = { ...item, id: randomId("item"), createdAt: new Date().toISOString() };
    data.inventoryItems.push(record);
    await saveDB(data);
    return record;
  },

  async adjustInventory(orgId: string, id: string, delta: number): Promise<StoredInventoryItem | null> {
    const data = await loadDB();
    const target = data.inventoryItems.find((i) => i.id === id && i.orgId === orgId);
    if (!target) return null;
    target.quantity += delta;
    await saveDB(data);
    return target;
  },

  async listStockMovements(orgId: string): Promise<StoredStockMovement[]> {
    return (await loadDB())
      .stockMovements.filter((m) => m.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
  },

  async saveStockMovement(mv: Omit<StoredStockMovement, "id" | "createdAt">): Promise<StoredStockMovement> {
    const data = await loadDB();
    const record: StoredStockMovement = { ...mv, id: randomId("smv"), createdAt: new Date().toISOString() };
    data.stockMovements.push(record);
    await saveDB(data);
    return record;
  },

  // ── Multas e sinistros ───────────────────────────────
  async listViolations(orgId: string): Promise<StoredViolation[]> {
    return (await loadDB())
      .violations.filter((v) => v.orgId === orgId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  },

  async saveViolation(v: Omit<StoredViolation, "id" | "createdAt">): Promise<StoredViolation> {
    const data = await loadDB();
    const record: StoredViolation = { ...v, id: randomId("vio"), createdAt: new Date().toISOString() };
    data.violations.push(record);
    await saveDB(data);
    return record;
  },

  async updateViolationStatus(orgId: string, id: string, status: string): Promise<StoredViolation | null> {
    const data = await loadDB();
    const target = data.violations.find((v) => v.id === id && v.orgId === orgId);
    if (!target) return null;
    target.status = status;
    await saveDB(data);
    return target;
  },

  async listIncidents(orgId: string): Promise<StoredIncident[]> {
    return (await loadDB())
      .incidents.filter((i) => i.orgId === orgId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  },

  async saveIncident(inc: Omit<StoredIncident, "id" | "createdAt">): Promise<StoredIncident> {
    const data = await loadDB();
    const record: StoredIncident = { ...inc, id: randomId("inc"), createdAt: new Date().toISOString() };
    data.incidents.push(record);
    await saveDB(data);
    return record;
  },

  async updateIncidentStatus(orgId: string, id: string, status: string): Promise<StoredIncident | null> {
    const data = await loadDB();
    const target = data.incidents.find((i) => i.id === id && i.orgId === orgId);
    if (!target) return null;
    target.status = status;
    await saveDB(data);
    return target;
  },

  // ── Viagens e checklists ─────────────────────────────
  async listTrips(orgId: string): Promise<StoredTrip[]> {
    return (await loadDB())
      .trips.filter((t) => t.orgId === orgId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  },

  async saveTrip(trip: Omit<StoredTrip, "id" | "createdAt">): Promise<StoredTrip> {
    const data = await loadDB();
    const record: StoredTrip = { ...trip, id: randomId("trip"), createdAt: new Date().toISOString() };
    data.trips.push(record);
    await saveDB(data);
    return record;
  },

  async closeTrip(orgId: string, id: string, kmEnd: number, endedAt: string): Promise<StoredTrip | null> {
    const data = await loadDB();
    const target = data.trips.find((t) => t.id === id && t.orgId === orgId);
    if (!target) return null;
    target.kmEnd = kmEnd;
    target.endedAt = endedAt;
    target.status = "closed";
    await saveDB(data);
    return target;
  },

  async listChecklists(orgId: string): Promise<StoredChecklistEntry[]> {
    return (await loadDB())
      .checklistEntries.filter((c) => c.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
  },

  async saveChecklist(entry: Omit<StoredChecklistEntry, "id" | "createdAt">): Promise<StoredChecklistEntry> {
    const data = await loadDB();
    const record: StoredChecklistEntry = { ...entry, id: randomId("chk"), createdAt: new Date().toISOString() };
    data.checklistEntries.push(record);
    await saveDB(data);
    return record;
  },

  // ── Telemetria ───────────────────────────────────────
  async listTelemetryEvents(orgId: string, vehicleId?: string): Promise<StoredTelemetryEvent[]> {
    return (await loadDB())
      .telemetryEvents.filter((e) => e.orgId === orgId && (!vehicleId || e.vehicleId === vehicleId))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, 500);
  },

  async saveTelemetryEvent(ev: Omit<StoredTelemetryEvent, "id" | "createdAt">): Promise<StoredTelemetryEvent> {
    const data = await loadDB();
    const record: StoredTelemetryEvent = { ...ev, id: randomId("tele"), createdAt: new Date().toISOString() };
    data.telemetryEvents.push(record);
    await saveDB(data);
    return record;
  },

  async findTelemetryByExternalId(orgId: string, externalId: string): Promise<StoredTelemetryEvent | null> {
    return (await loadDB()).telemetryEvents.find((e) => e.orgId === orgId && e.externalId === externalId) ?? null;
  },

  // ── WhatsApp (sandbox) ───────────────────────────────
  async listWhatsappMessages(orgId: string, limit = 50): Promise<StoredWhatsappMessage[]> {
    return (await loadDB())
      .whatsappMessages.filter((m) => m.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  },

  async findWhatsappByMessageId(orgId: string, messageId: string): Promise<StoredWhatsappMessage | null> {
    return (await loadDB()).whatsappMessages.find((m) => m.orgId === orgId && m.messageId === messageId) ?? null;
  },

  async saveWhatsappMessage(msg: Omit<StoredWhatsappMessage, "id" | "createdAt">): Promise<StoredWhatsappMessage> {
    const data = await loadDB();
    const record: StoredWhatsappMessage = { ...msg, id: randomId("wpp"), createdAt: new Date().toISOString() };
    data.whatsappMessages.push(record);
    await saveDB(data);
    return record;
  },

  async getWhatsappSession(orgId: string, phone: string): Promise<StoredWhatsappSession | null> {
    return (await loadDB()).whatsappSessions.find((s) => s.orgId === orgId && s.phone === phone) ?? null;
  },

  async saveWhatsappSession(session: Omit<StoredWhatsappSession, "id" | "updatedAt">): Promise<StoredWhatsappSession> {
    const data = await loadDB();
    const existing = data.whatsappSessions.find((s) => s.orgId === session.orgId && s.phone === session.phone);
    if (existing) {
      existing.vehicleId = session.vehicleId;
      existing.pendingJson = session.pendingJson;
      existing.updatedAt = new Date().toISOString();
      await saveDB(data);
      return existing;
    }
    const record: StoredWhatsappSession = { ...session, id: randomId("wpps"), updatedAt: new Date().toISOString() };
    data.whatsappSessions.push(record);
    await saveDB(data);
    return record;
  },

  async deleteWhatsappSession(orgId: string, phone: string): Promise<void> {
    const data = await loadDB();
    data.whatsappSessions = data.whatsappSessions.filter((s) => !(s.orgId === orgId && s.phone === phone));
    await saveDB(data);
  },

  async findMotoristaByPhone(phone: string): Promise<StoredMotorista | null> {
    const digits = phone.replace(/\D/g, "");
    if (!digits) return null;
    return (await loadDB()).motoristas.find((m) => m.phone && m.phone.replace(/\D/g, "").endsWith(digits.slice(-8))) ?? null;
  },

  async updateMotoristaPhone(orgId: string, id: string, phone: string): Promise<StoredMotorista | null> {
    const data = await loadDB();
    const target = data.motoristas.find((m) => m.id === id && m.orgId === orgId);
    if (!target) return null;
    target.phone = phone;
    await saveDB(data);
    return target;
  },

  // ── Billing (assinatura por veículo ativo) ───────────
  async listSubscriptions(orgId: string): Promise<StoredSubscription[]> {
    return (await loadDB())
      .subscriptions.filter((s) => s.orgId === orgId)
      .sort((a, b) => b.periodStart.localeCompare(a.periodStart));
  },

  async saveSubscription(sub: Omit<StoredSubscription, "id" | "createdAt">): Promise<StoredSubscription> {
    const data = await loadDB();
    const record: StoredSubscription = { ...sub, id: randomId("sub"), createdAt: new Date().toISOString() };
    data.subscriptions.push(record);
    await saveDB(data);
    return record;
  },

  async updateSubscriptionStatus(orgId: string, id: string, status: string): Promise<StoredSubscription | null> {
    const data = await loadDB();
    const target = data.subscriptions.find((s) => s.id === id && s.orgId === orgId);
    if (!target) return null;
    target.status = status;
    await saveDB(data);
    return target;
  },

  async listBillingEntries(orgId: string): Promise<StoredBillingEntry[]> {
    return (await loadDB())
      .billingEntries.filter((e) => e.orgId === orgId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  },

  async saveBillingEntry(entry: Omit<StoredBillingEntry, "id" | "createdAt">): Promise<StoredBillingEntry> {
    const data = await loadDB();
    const record: StoredBillingEntry = { ...entry, id: randomId("bill"), createdAt: new Date().toISOString() };
    data.billingEntries.push(record);
    await saveDB(data);
    return record;
  },

  async findBillingEntryByRef(orgId: string, externalRef: string): Promise<StoredBillingEntry | null> {
    return (await loadDB()).billingEntries.find((e) => e.orgId === orgId && e.externalRef === externalRef) ?? null;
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
  StoredFuelEntry,
  StoredExpense,
  StoredFleetDocument,
  StoredMaintenancePlan,
  StoredWorkOrder,
  StoredOccurrence,
  StoredReservation,
  StoredAutomation,
  StoredAutomationRun,
  StoredTire,
  StoredTireMovement,
  StoredInventoryItem,
  StoredStockMovement,
  StoredViolation,
  StoredIncident,
  StoredTrip,
  StoredChecklistEntry,
  StoredTelemetryEvent,
  StoredWhatsappMessage,
  StoredWhatsappSession,
  StoredSubscription,
  StoredBillingEntry,
};
