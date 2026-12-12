import { db } from "./db";
import { priceCentsPerLiter } from "./fleet-math";

/**
 * WhatsApp sandbox: conversa determinística de abastecimento.
 * Fluxo: motorista envia texto → extrai valor/km/litros → pede o que falta →
 * confirma → registra o lançamento único (externalId = message_id) e devolve
 * protocolo. Dedup por message_id; resposta sai como "out" registrada.
 * Nenhuma chamada a API real do WhatsApp neste modo.
 */

export interface PendingFuel {
  totalCents?: number;
  km?: number;
  liters?: number;
  fullTank?: boolean;
}

function parseNumberBR(raw: string): number | null {
  const cleaned = raw.replace(/\./g, "").replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseFuelText(text: string, pending: PendingFuel): PendingFuel {
  const out = { ...pending };
  const money = /R\$\s*([\d.]+(?:,\d+)?)/i.exec(text);
  if (money) {
    const v = parseNumberBR(money[1]);
    if (v !== null) out.totalCents = Math.round(v * 100);
  }
  const kmMatch = /([\d.]{3,}(?:,\d+)?)\s*km/i.exec(text);
  if (kmMatch) {
    const v = parseNumberBR(kmMatch[1]);
    if (v !== null) out.km = Math.round(v);
  }
  const litersMatch = /([\d]+(?:[.,]\d+)?)\s*l(?:itros)?\b/i.exec(text);
  if (litersMatch) {
    const v = parseNumberBR(litersMatch[1].replace(".", ""));
    if (v !== null) out.liters = v;
  }
  if (/cheio/i.test(text)) out.fullTank = true;
  if (/parcial/i.test(text)) out.fullTank = false;
  // Mensagem só com número (resposta a pergunta de litros): "45" ou "45,5"
  if (out.liters === undefined && /^\s*[\d.,]+\s*(l|litros)?\s*$/i.test(text)) {
    const v = parseNumberBR(text.trim().replace(/\s*l.*/i, ""));
    if (v !== null && v <= 5000) out.liters = v;
  }
  if (/cheio/i.test(text)) out.fullTank = true;
  return out;
}

export interface WhatsappResult {
  reply: string;
  protocol?: string;
  fuelEntryId?: string;
  deduplicated?: boolean;
}

export async function handleWhatsappInbound(input: {
  from: string;
  text: string;
  messageId: string;
}): Promise<WhatsappResult> {
  const motorista = await db.findMotoristaByPhone(input.from);
  if (!motorista) {
    return { reply: "Número não reconhecido. Cadastre seu telefone no perfil de motorista e tente novamente." };
  }
  const orgId = motorista.orgId;

  const duplicate = await db.findWhatsappByMessageId(orgId, input.messageId);
  if (duplicate) {
    return { reply: "Mensagem já recebida (duplicidade ignorada).", deduplicated: true };
  }

  await db.saveWhatsappMessage({
    orgId,
    fromNumber: input.from,
    direction: "in",
    text: input.text,
    messageId: input.messageId,
    status: "received",
  });

  const session = await db.getWhatsappSession(orgId, input.from);
  let pending: PendingFuel = {};
  try {
    pending = session ? (JSON.parse(session.pendingJson) as PendingFuel) : {};
  } catch { /* sessão corrompida: recomeça */ }

  pending = parseFuelText(input.text, pending);

  const vehicles = await db.listVeiculos(orgId);
  const vehicle = vehicles.find((v) => v.motoristaId === motorista.id) ?? vehicles[0];

  let reply: string;
  let protocol: string | undefined;
  let fuelEntryId: string | undefined;

  if (pending.liters === undefined) {
    await db.saveWhatsappSession({ orgId, phone: input.from, vehicleId: vehicle?.id, pendingJson: JSON.stringify(pending) });
    reply = "Anotei o abastecimento. Quantos litros? (ex.: 45) E foi tanque cheio?";
  } else if (pending.km === undefined) {
    await db.saveWhatsappSession({ orgId, phone: input.from, vehicleId: vehicle?.id, pendingJson: JSON.stringify(pending) });
    reply = "Litros anotados. Qual é o hodômetro atual (km)?";
  } else if (pending.totalCents === undefined) {
    await db.saveWhatsappSession({ orgId, phone: input.from, vehicleId: vehicle?.id, pendingJson: JSON.stringify(pending) });
    reply = "Quase lá: qual foi o valor total (R$)?";
  } else if (!vehicle) {
    reply = "Não encontrei veículo atribuído a você. Procure o gestor da frota.";
  } else {
    const entry = await db.saveFuelEntry({
      orgId,
      userId: motorista.id,
      vehicleId: vehicle.id,
      driverId: motorista.id,
      fuelType: vehicle.fuelType ?? "combustível",
      liters: pending.liters,
      totalCents: pending.totalCents,
      fullTank: pending.fullTank ?? false,
      odometerKm: pending.km,
      occurredAt: new Date().toISOString(),
      externalId: input.messageId,
      hasReceipt: false,
      source: "whatsapp",
    });
    protocol = `AB-${entry.id.slice(0, 8).toUpperCase()}`;
    fuelEntryId = entry.id;
    const price = priceCentsPerLiter(pending.totalCents, pending.liters);
    reply =
      `Abastecimento registrado (protocolo ${protocol}): ${pending.liters}L a ` +
      `${price !== null ? (price / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "?"} = ` +
      `${(pending.totalCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.km ${pending.km}. Obrigado!`;
    await db.deleteWhatsappSession(orgId, input.from);
  }

  await db.saveWhatsappMessage({
    orgId,
    fromNumber: input.from,
    direction: "out",
    text: reply,
    status: "replied",
  });

  return { reply, protocol, fuelEntryId };
}
