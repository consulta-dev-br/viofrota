import { db } from "./db";
import { decodePayload, VioClientError } from "./vio-client";
import { validateMotorista, validateVeiculo, ageFromDate, parseDate } from "./rules";
import { toStringFields } from "./audit";
import { savePhoto } from "./photos";
import { sha256 } from "./security";
import { assertCanWrite, assertScope, type ActorContext } from "./require-user";
import { dispatchWebhooksForUser } from "./webhook";
import { getExpiringItems, expirySummary } from "./expiry";
import { getFleetSummary } from "./fleet-report";
import { checkRecall } from "./recall-client";
import { overTank, priceCentsPerLiter } from "./fleet-math";

/**
 * Servidor MCP do viofrota (JSON-RPC 2.0 sobre HTTP, stateless).
 * Transporte: POST /api/mcp com X-API-Key (escopo mcp:tools) ou sessão.
 * Tools expõem as operações de consulta para agentes externos; a tool
 * render_consulta_card devolve uma superfície A2UI (padrão Google
 * agent-to-UI) para o host renderizar o cartão da consulta.
 */

interface ToolDef {
  name: string;
  description: string;
  scope: string;
  inputSchema: Record<string, unknown>;
}

const TOOLS: ToolDef[] = [
  {
    name: "viofrota.decode_document",
    description: "Decodifica um QR Code VIO (CNH, CIN, CRLV-e) e devolve os campos estruturados.",
    scope: "decode",
    inputSchema: {
      type: "object",
      properties: {
        payload_base64: { type: "string", description: "Conteúdo do QR Code em Base64" },
        include_photo_base64: { type: "boolean", default: false },
      },
      required: ["payload_base64"],
    },
  },
  {
    name: "viofrota.create_motorista",
    description: "Lê CNH/CIN do QR Code, valida (idade, CPF, vencimento) e cadastra o motorista da organização.",
    scope: "motoristas:write",
    inputSchema: {
      type: "object",
      properties: { payload_base64: { type: "string" } },
      required: ["payload_base64"],
    },
  },
  {
    name: "viofrota.create_veiculo",
    description: "Valida o CRLV-e do QR Code (placa, Renavam, proprietário) e cadastra o veículo.",
    scope: "veiculos:write",
    inputSchema: {
      type: "object",
      properties: {
        payload_base64: { type: "string" },
        placa_informada: { type: "string" },
      },
      required: ["payload_base64"],
    },
  },
  {
    name: "viofrota.checkin_document",
    description: "Registra check-in de portaria a partir do QR Code e devolve a sugestão de liberação.",
    scope: "checkin:write",
    inputSchema: {
      type: "object",
      properties: {
        payload_base64: { type: "string" },
        regra_idade_minima: { type: "number" },
      },
      required: ["payload_base64"],
    },
  },
  {
    name: "viofrota.list_motoristas",
    description: "Lista os motoristas cadastrados na organização.",
    scope: "motoristas:read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "viofrota.list_consultas",
    description: "Lista o histórico de consultas da organização (mais recentes primeiro).",
    scope: "consultas:read",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", default: 20 } },
      additionalProperties: false,
    },
  },
  {
    name: "viofrota.list_expiring_documents",
    description: "Lista documentos (CNH/CIN) vencidos ou vencendo na janela em dias.",
    scope: "consultas:read",
    inputSchema: {
      type: "object",
      properties: { dias: { type: "number", default: 90 } },
      additionalProperties: false,
    },
  },
  {
    name: "viofrota.fleet_summary",
    description: "Resumo executivo da frota: veículos, gasto de combustível, custo/km, ocorrências abertas e manutenções devidas.",
    scope: "frota:read",
    inputSchema: { type: "object", properties: { dias: { type: "number", default: 30 } }, additionalProperties: false },
  },
  {
    name: "viofrota.list_vehicles",
    description: "Lista os veículos cadastrados na organização.",
    scope: "frota:read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "viofrota.record_fuel_entry",
    description: "Registra um abastecimento (litros, total em centavos, tanque cheio, hodômetro) com idempotência por external_id.",
    scope: "frota:write",
    inputSchema: {
      type: "object",
      properties: {
        vehicle_id: { type: "string" },
        liters: { type: "number" },
        total_cents: { type: "number" },
        full_tank: { type: "boolean" },
        odometer_km: { type: "number" },
        station: { type: "string" },
        external_id: { type: "string" },
      },
      required: ["vehicle_id", "liters", "total_cents", "full_tank", "odometer_km"],
    },
  },
  {
    name: "viofrota.list_occurrences",
    description: "Lista ocorrências da central da organização.",
    scope: "ocorrencias:manage",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "viofrota.create_occurrence",
    description: "Abre uma ocorrência na central (título, categoria, severidade).",
    scope: "ocorrencias:manage",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        category: { type: "string" },
        severity: { type: "string", enum: ["low", "medium", "high", "critical"] },
        vehicle_id: { type: "string" },
        description: { type: "string" },
      },
      required: ["title", "category"],
    },
  },
  {
    name: "viofrota.telemetry_latest",
    description: "Última posição conhecida por veículo (telemetria), com idade do dado em minutos.",
    scope: "frota:read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "viofrota.billing_summary",
    description: "Resumo de faturamento da organização: faturas, cobrado, pago, créditos e saldo em centavos.",
    scope: "billing:manage",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "viofrota.check_recall",
    description: "Consulta recalls (base Procon-SP via recall.consulta.dev.br) para um veículo da organização, por chassi/marca/modelo/ano.",
    scope: "frota:read",
    inputSchema: {
      type: "object",
      properties: {
        vehicle_id: { type: "string" },
        chassi: { type: "string" },
        marca_modelo: { type: "string" },
        ano: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "viofrota.render_consulta_card",
    description: "Devolve uma superfície A2UI (cartão) de uma consulta, para o host renderizar na interface do agente.",
    scope: "consultas:read",
    inputSchema: {
      type: "object",
      properties: { consulta_id: { type: "string" } },
      required: ["consulta_id"],
    },
  },
];

async function audit(
  ctx: ActorContext,
  fluxo: "motorista" | "veiculo" | "checkin" | "decode",
  sucesso: boolean,
  campos: Record<string, string>,
  payloadHash: string,
  extra?: { erro?: string; templateName?: string; photoFile?: string; problemas?: string[] },
): Promise<void> {
  await db.saveConsulta({
    orgId: ctx.orgId,
    userId: ctx.id,
    fluxo,
    sucesso,
    erro: extra?.erro,
    templateName: extra?.templateName,
    campos,
    payloadHash,
    photoFile: extra?.photoFile,
    problemas: extra?.problemas,
  });
}

async function callTool(ctx: ActorContext, name: string, args: Record<string, unknown>): Promise<unknown> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`Ferramenta desconhecida: ${name}`);
  assertScope(ctx, tool.scope);
  const needsWrite = tool.scope.endsWith(":write") || name === "viofrota.decode_document";
  if (needsWrite) assertCanWrite(ctx);

  const payloadBase64 = typeof args.payload_base64 === "string" ? args.payload_base64 : "";

  switch (name) {
    case "viofrota.decode_document": {
      if (payloadBase64.length < 16) throw new Error("payload_base64 inválido");
      const payloadHash = sha256(payloadBase64).slice(0, 32);
      const result = await decodePayload(payloadBase64, args.include_photo_base64 === true);
      const campos = result.success ? toStringFields(result.data || {}) : {};
      const photoFile =
        result.success && result.photo_base64 ? savePhoto(ctx.orgId, payloadHash, result.photo_base64) : undefined;
      await audit(ctx, "decode", result.success, campos, payloadHash, {
        erro: result.success ? undefined : result.error,
        templateName: result.metadata?.template_name,
        photoFile,
      });
      if (result.success) {
        void dispatchWebhooksForUser(ctx.orgId, ctx.id, "document.decoded", {
          fluxo: "decode",
          template_name: result.metadata?.template_name,
          campos,
          has_photo: Boolean(photoFile),
          photo_base64: result.photo_base64 || undefined,
        }).catch(() => undefined);
      }
      return result;
    }

    case "viofrota.create_motorista": {
      if (payloadBase64.length < 16) throw new Error("payload_base64 inválido");
      const payloadHash = sha256(payloadBase64).slice(0, 32);
      const result = await decodePayload(payloadBase64, true);
      if (!result.success) {
        await audit(ctx, "motorista", false, {}, payloadHash, { erro: result.error || "Falha de decodificação" });
        return { success: false, error: result.error || "Falha de decodificação" };
      }
      const validation = validateMotorista(result.data || {}, result.metadata?.template_name);
      const campos = toStringFields(result.data || {});
      const photoFile = result.photo_base64 ? savePhoto(ctx.orgId, payloadHash, result.photo_base64) : undefined;
      if (validation.problemas.length > 0) {
        await audit(ctx, "motorista", false, campos, payloadHash, {
          erro: "Validação recusada",
          templateName: result.metadata?.template_name,
          photoFile,
          problemas: validation.problemas,
        });
        void dispatchWebhooksForUser(ctx.orgId, ctx.id, "document.rejected", {
          fluxo: "motorista",
          campos,
          problemas: validation.problemas,
        }).catch(() => undefined);
        return { success: false, code: "VALIDATION_FAILED", problemas: validation.problemas };
      }
      const motorista = await db.saveMotorista({
        orgId: ctx.orgId,
        userId: ctx.id,
        nome: validation.nome!,
        cpf: validation.cpf!,
        dataNascimento: validation.dataNascimento!,
        documento: validation.documento || "não identificado",
        tipoDocumento: validation.tipoDocumento,
        categoria: validation.categoria || undefined,
        validade: validation.validade || undefined,
        payloadHash,
        photoFile,
        templateName: result.metadata?.template_name,
      });
      await audit(ctx, "motorista", true, campos, payloadHash, { templateName: result.metadata?.template_name, photoFile });
      void dispatchWebhooksForUser(ctx.orgId, ctx.id, "document.decoded", {
        fluxo: "motorista",
        template_name: result.metadata?.template_name,
        campos,
        motorista,
        has_photo: Boolean(photoFile),
        photo_base64: result.photo_base64 || undefined,
      }).catch(() => undefined);
      return { success: true, motorista };
    }

    case "viofrota.create_veiculo": {
      if (payloadBase64.length < 16) throw new Error("payload_base64 inválido");
      const payloadHash = sha256(payloadBase64).slice(0, 32);
      const result = await decodePayload(payloadBase64, false);
      if (!result.success) {
        await audit(ctx, "veiculo", false, {}, payloadHash, { erro: result.error || "Falha de decodificação" });
        return { success: false, error: result.error || "Falha de decodificação" };
      }
      const placaInformada = typeof args.placa_informada === "string" ? args.placa_informada : undefined;
      const validation = validateVeiculo(result.data || {}, placaInformada);
      const campos = toStringFields(result.data || {});
      if (validation.problemas.length > 0) {
        await audit(ctx, "veiculo", false, campos, payloadHash, {
          erro: "Validação recusada",
          templateName: result.metadata?.template_name,
          problemas: validation.problemas,
        });
        return { success: false, code: "VALIDATION_FAILED", problemas: validation.problemas };
      }
      const veiculo = await db.saveVeiculo({
        orgId: ctx.orgId,
        userId: ctx.id,
        placa: validation.placa!,
        renavam: validation.renavam!,
        chassi: validation.chassi || undefined,
        marcaModelo: validation.marcaModelo || "não identificado",
        anoFabricacao: validation.anoFabricacao || undefined,
        cor: validation.cor || undefined,
        proprietario: validation.proprietario!,
        placaConfere: validation.placaConfere,
        payloadHash,
        templateName: result.metadata?.template_name,
      });
      await audit(ctx, "veiculo", true, campos, payloadHash, { templateName: result.metadata?.template_name });
      return { success: true, veiculo };
    }

    case "viofrota.checkin_document": {
      if (payloadBase64.length < 16) throw new Error("payload_base64 inválido");
      const payloadHash = sha256(payloadBase64).slice(0, 32);
      const result = await decodePayload(payloadBase64, true);
      if (!result.success) {
        await audit(ctx, "checkin", false, {}, payloadHash, { erro: result.error || "Falha de decodificação" });
        return { success: false, error: result.error || "Falha de decodificação" };
      }
      const validation = validateMotorista(result.data || {}, result.metadata?.template_name);
      const photoFile = result.photo_base64 ? savePhoto(ctx.orgId, payloadHash, result.photo_base64) : undefined;
      const minAge = typeof args.regra_idade_minima === "number" ? args.regra_idade_minima : 18;
      const nascimento = parseDate(validation.dataNascimento);
      const idade = nascimento ? ageFromDate(nascimento) : null;
      const liberado = validation.problemas.length === 0 && idade !== null && idade >= minAge;
      const checkin = await db.saveCheckin({
        orgId: ctx.orgId,
        userId: ctx.id,
        nome: validation.nome || "não identificado",
        documento: validation.documento || "não identificado",
        tipoDocumento: validation.tipoDocumento,
        liberado,
        motivo: liberado ? "Regras atendidas" : validation.problemas.join("; ") || "Regra não atendida",
        photoFile,
      });
      await audit(ctx, "checkin", liberado, toStringFields(result.data || {}), payloadHash, {
        templateName: result.metadata?.template_name,
        photoFile,
      });
      return { success: true, checkin, sugestao: liberado ? "liberar" : "bloquear" };
    }

    case "viofrota.list_motoristas":
      return { motoristas: await db.listMotoristas(ctx.orgId) };

    case "viofrota.list_consultas": {
      const limit = typeof args.limit === "number" && args.limit > 0 ? Math.min(Math.floor(args.limit), 100) : 20;
      return { consultas: await db.listConsultas(ctx.orgId, limit) };
    }

    case "viofrota.list_expiring_documents": {
      const dias = typeof args.dias === "number" && args.dias > 0 ? Math.min(Math.floor(args.dias), 365) : 90;
      const items = await getExpiringItems(ctx.orgId, dias);
      return { items, summary: expirySummary(items) };
    }

    case "viofrota.fleet_summary": {
      const dias = typeof args.dias === "number" && args.dias > 0 ? Math.min(Math.floor(args.dias), 365) : 30;
      return { summary: await getFleetSummary(ctx.orgId, dias) };
    }

    case "viofrota.list_vehicles":
      return { veiculos: await db.listVeiculos(ctx.orgId) };

    case "viofrota.record_fuel_entry": {
      const vehicleId = typeof args.vehicle_id === "string" ? args.vehicle_id : "";
      const vehicle = await db.getVeiculo(ctx.orgId, vehicleId);
      if (!vehicle) throw new Error("Veículo não encontrado nesta organização");
      const externalId = typeof args.external_id === "string" ? args.external_id : undefined;
      if (externalId) {
        const existing = await db.findFuelEntryByExternalId(ctx.orgId, externalId);
        if (existing) return { success: true, abastecimento: existing, idempotent: true };
      }
      const liters = typeof args.liters === "number" ? args.liters : 0;
      const totalCents = typeof args.total_cents === "number" ? Math.round(args.total_cents) : 0;
      const odometerKm = typeof args.odometer_km === "number" ? Math.round(args.odometer_km) : 0;
      const record = await db.saveFuelEntry({
        orgId: ctx.orgId,
        userId: ctx.id,
        vehicleId: vehicle.id,
        station: typeof args.station === "string" ? args.station : undefined,
        fuelType: vehicle.fuelType ?? "combustível",
        liters,
        totalCents,
        fullTank: args.full_tank === true,
        odometerKm,
        occurredAt: new Date().toISOString(),
        externalId,
        source: "mcp",
      });
      if (odometerKm > (vehicle.odometerKm ?? 0)) {
        await db.updateVeiculo(ctx.orgId, vehicle.id, { odometerKm });
      }
      return {
        success: true,
        abastecimento: record,
        priceCentsPerLiter: priceCentsPerLiter(totalCents, liters),
        overTank: overTank(liters, vehicle.tankCapacityL ?? null) === "matched",
      };
    }

    case "viofrota.list_occurrences":
      return { ocorrencias: await db.listOccurrences(ctx.orgId) };

    case "viofrota.create_occurrence": {
      const title = typeof args.title === "string" ? args.title : "";
      const category = typeof args.category === "string" ? args.category : "Geral";
      if (!title) throw new Error("title é obrigatório");
      const severity = ["low", "medium", "high", "critical"].includes(String(args.severity)) ? String(args.severity) : "medium";
      const occ = await db.saveOccurrence({
        orgId: ctx.orgId,
        userId: ctx.id,
        title,
        description: typeof args.description === "string" ? args.description : undefined,
        category,
        severity,
        status: "open",
        vehicleId: typeof args.vehicle_id === "string" ? args.vehicle_id : undefined,
      });
      return { success: true, ocorrencia: occ };
    }

    case "viofrota.telemetry_latest": {
      const events = await db.listTelemetryEvents(ctx.orgId);
      const byVehicle = new Map<string, (typeof events)[number]>();
      for (const e of events) if (!byVehicle.has(e.vehicleId)) byVehicle.set(e.vehicleId, e);
      const now = Date.now();
      return {
        latest: [...byVehicle.values()].map((e) => ({
          ...e,
          staleMinutes: Math.floor((now - new Date(e.occurredAt).getTime()) / 60_000),
        })),
      };
    }

    case "viofrota.billing_summary": {
      const subscriptions = await db.listSubscriptions(ctx.orgId);
      const entries = await db.listBillingEntries(ctx.orgId);
      const sum = (type: string) => entries.filter((e) => e.type === type).reduce((s, e) => s + e.amountCents, 0);
      const charged = sum("charge");
      const paid = sum("payment");
      const credits = sum("credit");
      return { subscriptions, entries, summary: { chargedCents: charged, paidCents: paid, creditsCents: credits, balanceCents: charged - paid - credits } };
    }

    case "viofrota.check_recall": {
      let query: { chassi?: string; marcaModelo?: string; anoFabricacao?: string } = {};
      if (typeof args.vehicle_id === "string" && args.vehicle_id) {
        const vehicle = await db.getVeiculo(ctx.orgId, args.vehicle_id);
        if (!vehicle) throw new Error("Veículo não encontrado nesta organização");
        query = { chassi: vehicle.chassi, marcaModelo: vehicle.marcaModelo, anoFabricacao: vehicle.anoFabricacao };
      } else {
        query = {
          chassi: typeof args.chassi === "string" ? args.chassi : undefined,
          marcaModelo: typeof args.marca_modelo === "string" ? args.marca_modelo : undefined,
          anoFabricacao: typeof args.ano === "string" ? args.ano : undefined,
        };
      }
      const recall = await checkRecall(query);
      return { recall };
    }

    case "viofrota.render_consulta_card": {
      const consultaId = typeof args.consulta_id === "string" ? args.consulta_id : "";
      const consulta = (await db.listConsultas(ctx.orgId, 200)).find((c) => c.id === consultaId);
      if (!consulta) throw new Error("Consulta não encontrada nesta organização");
      const entries = Object.entries(consulta.campos).slice(0, 12);
      const fieldIds = entries.map((_, i) => `field-${i}`);
      return {
        a2ui: {
          surfaceId: `consulta-${consulta.id}`,
          components: [
            { id: "root", component: "Column", children: ["title", "status", ...fieldIds, ...(consulta.photoFile ? ["photo-hint"] : [])] },
            { id: "title", component: "Text", text: { literalString: consulta.templateName || "Consulta de documento" }, usageHint: "h2" },
            {
              id: "status",
              component: "Text",
              text: { literalString: consulta.sucesso ? "Consulta concluída" : `Falha: ${consulta.erro || "ver detalhes"}` },
            },
            ...entries.map(([key, value], i) => ({
              id: `field-${i}`,
              component: "Text",
              text: { literalString: `${key}: ${value}` },
            })),
            ...(consulta.photoFile
              ? [{ id: "photo-hint", component: "Text", text: { literalString: "Foto do documento disponível no painel (requer sessão)" } }]
              : []),
          ],
        },
        consulta,
      };
    }

    default:
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
}

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function rpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function handleMcpRequest(ctx: ActorContext, payload: unknown): Promise<unknown> {
  const handleOne = async (item: RpcRequest): Promise<unknown> => {
    const id = item.id ?? null;
    const method = item.method ?? "";
    if (method.startsWith("notifications/")) return null;
    try {
      switch (method) {
        case "initialize":
          return {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: typeof item.params?.protocolVersion === "string" ? item.params.protocolVersion : "2025-03-26",
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: "viofrota", version: "0.1.0" },
            },
          };
        case "ping":
          return { jsonrpc: "2.0", id, result: {} };
        case "tools/list":
          return {
            jsonrpc: "2.0",
            id,
            result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) },
          };
        case "tools/call": {
          const name = typeof item.params?.name === "string" ? item.params.name : "";
          const args = (item.params?.arguments as Record<string, unknown>) ?? {};
          try {
            const structured = await callTool(ctx, name, args);
            return {
              jsonrpc: "2.0",
              id,
              result: {
                content: [{ type: "text", text: JSON.stringify(structured) }],
                structuredContent: structured,
                isError: false,
              },
            };
          } catch (error) {
            const message =
              error instanceof VioClientError
                ? error.message
                : error instanceof Error
                  ? error.message
                  : "erro interno";
            return {
              jsonrpc: "2.0",
              id,
              result: { content: [{ type: "text", text: message }], isError: true },
            };
          }
        }
        default:
          return rpcError(id, -32601, `Método não suportado: ${method}`);
      }
    } catch (error) {
      return rpcError(id, -32603, error instanceof Error ? error.message : "erro interno");
    }
  };

  if (Array.isArray(payload)) {
    const responses = (await Promise.all(payload.map((item) => handleOne(item as RpcRequest)))).filter(
      (r) => r !== null,
    );
    return responses.length ? responses : null;
  }
  return handleOne(payload as RpcRequest);
}

export { TOOLS as MCP_TOOLS };
