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
  "frota:read",
  "frota:write",
  "financeiro:manage",
  "automacoes:manage",
  "ocorrencias:manage",
  "operacoes:manage",
  "pneus:manage",
  "estoque:manage",
  "multas:manage",
  "telemetria:write",
  "billing:manage",
] as const;

export const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.enum(API_KEY_SCOPES)).min(1).max(API_KEY_SCOPES.length),
});

export const createVehicleSchema = z.object({
  placa: z.string().trim().min(5).max(10),
  renavam: z.string().trim().min(1).max(20),
  chassi: z.string().trim().max(30).optional(),
  marcaModelo: z.string().trim().min(1).max(80),
  anoFabricacao: z.string().trim().max(20).optional(),
  cor: z.string().trim().max(30).optional(),
  proprietario: z.string().trim().min(1).max(120),
  tankCapacityL: z.number().positive().max(2000).nullable().optional(),
  odometerKm: z.number().int().min(0).max(9_999_999).optional(),
  fuelType: z.string().trim().max(30).optional(),
  branch: z.string().trim().max(60).optional(),
  costCenter: z.string().trim().max(60).optional(),
  engineHours: z.number().min(0).optional(),
  requiredCategory: z.string().trim().max(10).optional(),
  baseLat: z.number().min(-90).max(90).optional(),
  baseLng: z.number().min(-180).max(180).optional(),
  cep: z.string().trim().max(12).optional(),
  street: z.string().trim().max(160).optional(),
  neighborhood: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(4).optional(),
  cityCode: z.string().trim().max(10).optional(),
});

export const updateVehicleSchema = createVehicleSchema.partial().extend({
  id: z.string().min(1),
  status: z.enum(["available", "reserved", "in_operation", "maintenance", "blocked", "inactive"]).optional(),
});

export const fuelEntrySchema = z.object({
  vehicleId: z.string().min(1),
  driverId: z.string().max(64).optional(),
  station: z.string().trim().max(80).optional(),
  fuelType: z.string().trim().max(30).optional(),
  liters: z.number().positive().max(5000),
  totalCents: z.number().int().positive().max(10_000_000_00),
  fullTank: z.boolean(),
  odometerKm: z.number().int().min(0).max(9_999_999),
  occurredAt: z.string().datetime().optional(),
  externalId: z.string().trim().max(120).optional(),
  hasReceipt: z.boolean().optional(),
  feeCents: z.number().int().min(0).optional(),
  receiptTotalCents: z.number().int().min(0).nullable().optional(),
});

export const expenseSchema = z.object({
  category: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(280),
  amountCents: z.number().int().positive().max(100_000_000),
  supplier: z.string().trim().max(120).optional(),
  vehicleId: z.string().max(64).optional(),
  costCenter: z.string().trim().max(60).optional(),
  competence: z.string().regex(/^\d{4}-\d{2}$/, "Competência YYYY-MM"),
  splitParts: z.number().int().min(1).max(24).optional(),
  externalId: z.string().trim().max(120).optional(),
  hasReceipt: z.boolean().optional(),
});

export const fleetDocumentSchema = z.object({
  kind: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(120),
  holderType: z.enum(["vehicle", "driver"]),
  holderId: z.string().min(1),
  validUntil: z.string().min(8).max(20),
  responsible: z.string().trim().max(80).optional(),
});

export const maintenancePlanSchema = z.object({
  vehicleId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  intervalKm: z.number().int().positive().nullable().optional(),
  intervalDays: z.number().int().positive().nullable().optional(),
  lastServiceKm: z.number().int().min(0).nullable().optional(),
  intervalHours: z.number().min(0).nullable().optional(),
  lastServiceHours: z.number().min(0).nullable().optional(),
  lastServiceAt: z.string().max(20).nullable().optional(),
});

export const workOrderSchema = z.object({
  vehicleId: z.string().min(1),
  planId: z.string().max(64).optional(),
  title: z.string().trim().min(1).max(120),
  budgetCents: z.number().int().min(0).nullable().optional(),
  odometerKm: z.number().int().min(0).nullable().optional(),
  dueAt: z.string().datetime().optional(),
  kind: z.enum(["preventive", "corrective"]).optional(),
  actualCostCents: z.number().int().min(0).nullable().optional(),
  hasReceipt: z.boolean().optional(),
  component: z.string().trim().max(80).optional(),
});

export const occurrenceSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().min(1).max(60),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  vehicleId: z.string().max(64).optional(),
  assigneeUserId: z.string().max(64).optional(),
  dueAt: z.string().datetime().optional(),
});

export const occurrencePatchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["open", "in_progress", "waiting_evidence", "resolved", "reopened", "discarded"]).optional(),
  assigneeUserId: z.string().max(64).optional(),
  dueAt: z.string().datetime().optional(),
  evidence: z.string().trim().max(2000).optional(),
  severity: z.enum(["low", "medium", "high", "critical"]).optional(),
});

export const reservationSchema = z.object({
  vehicleId: z.string().min(1),
  purpose: z.string().trim().max(200).optional(),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
});

export const reservationPatchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["requested", "approved", "rejected", "cancelled", "completed"]),
});

export const createAutomationSchema = z.object({
  templateId: z.string().regex(/^A\d{3}$/),
  name: z.string().trim().min(1).max(120).optional(),
  scopeVehicleId: z.string().max(64).optional(),
  cooldownHours: z.number().int().min(1).max(720).default(24),
  escalationHours: z.number().int().min(1).max(720).optional(),
  conditions: z
    .array(z.object({ metric: z.string().min(1), operator: z.enum(["gt", "gte", "lt", "lte", "eq"]), value: z.number() }))
    .min(1)
    .max(20)
    .optional(),
});

export const automationActionSchema = z.object({
  id: z.string().min(1),
  action: z.enum(["preview", "request_approval", "activate", "pause", "run"]),
  token: z.string().max(256).optional(),
});

export const tireSchema = z.object({
  vehicleId: z.string().max(64).optional(),
  serial: z.string().trim().min(1).max(60),
  brand: z.string().trim().max(60).optional(),
  size: z.string().trim().max(30).optional(),
  position: z.string().trim().max(30).optional(),
  status: z.enum(["mounted", "spare", "workshop", "scrapped"]).default("spare"),
  mountedAtKm: z.number().int().min(0).nullable().optional(),
  treadDepthMm: z.number().min(0).max(30).nullable().optional(),
  pressurePsi: z.number().min(0).max(300).nullable().optional(),
  recapCount: z.number().int().min(0).max(20).optional(),
  costCents: z.number().int().min(0).nullable().optional(),
});

export const tireMovementSchema = z.object({
  tireId: z.string().min(1),
  vehicleId: z.string().max(64).optional(),
  type: z.enum(["mount", "unmount", "rotate", "inspect", "recap", "scrap"]),
  odometerKm: z.number().int().min(0).nullable().optional(),
  treadDepthMm: z.number().min(0).max(30).nullable().optional(),
  pressurePsi: z.number().min(0).max(300).nullable().optional(),
  reason: z.string().trim().max(200).optional(),
  occurredAt: z.string().datetime().optional(),
});

export const inventoryItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().min(1).max(60),
  initialQuantity: z.number().int().min(0).optional(),
  minQuantity: z.number().int().min(0).optional(),
  unitCostCents: z.number().int().min(0).optional(),
  location: z.string().trim().max(60).optional(),
});

export const stockMovementSchema = z.object({
  itemId: z.string().min(1),
  type: z.enum(["in", "out", "adjust"]),
  quantity: z.number().int().min(1).max(1_000_000),
  reason: z.string().trim().max(200).optional(),
  workOrderId: z.string().max(64).optional(),
});

export const violationSchema = z.object({
  vehicleId: z.string().min(1),
  driverId: z.string().max(64).optional(),
  authority: z.string().trim().min(1).max(80),
  occurredAt: z.string().datetime(),
  location: z.string().trim().max(200).optional(),
  amountCents: z.number().int().min(0),
  deadlineIndication: z.string().max(20).optional(),
  deadlineAppeal: z.string().max(20).optional(),
  deadlinePayment: z.string().max(20).optional(),
  externalId: z.string().trim().max(120).optional(),
});

export const incidentSchema = z.object({
  vehicleId: z.string().min(1),
  occurredAt: z.string().datetime(),
  description: z.string().trim().min(1).max(2000),
  kind: z.enum(["accident", "theft", "fire", "other"]),
  insurer: z.string().trim().max(80).optional(),
  franchiseCents: z.number().int().min(0).nullable().optional(),
  unavailableUntil: z.string().max(30).optional(),
});

export const tripSchema = z.object({
  vehicleId: z.string().min(1),
  driverId: z.string().max(64).optional(),
  origin: z.string().trim().min(1).max(160),
  destination: z.string().trim().min(1).max(160),
  purpose: z.string().trim().max(200).optional(),
  costCenter: z.string().trim().max(60).optional(),
  startedAt: z.string().datetime(),
  kmStart: z.number().int().min(0),
});

export const checklistSchema = z.object({
  vehicleId: z.string().min(1),
  templateName: z.string().trim().min(1).max(80),
  version: z.number().int().min(1).default(1),
  hasPhoto: z.boolean().optional(),
  answers: z
    .array(
      z.object({
        label: z.string().min(1).max(120),
        result: z.enum(["ok", "fail", "na"]),
        critical: z.boolean().optional(),
        photoRequired: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const checkinSchema = z.object({
  payload_base64: z.string().min(16).max(256_000),
  /** Regra de liberação vinda do sistema do cliente (decisão final é dele). */
  regra_idade_minima: z.number().int().min(0).max(120).optional(),
});
