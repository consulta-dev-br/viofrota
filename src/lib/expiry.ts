import { db } from "./db";
import { parseDate } from "./rules";

export type ExpiryLevel = "overdue" | "critical" | "warning" | "ok";

export interface ExpiringItem {
  kind: "motorista" | "documento";
  id: string;
  nome: string;
  documento: string;
  validade: string;
  expiresAt: string;
  daysUntil: number;
  level: ExpiryLevel;
}

export function expiryLevel(daysUntil: number): ExpiryLevel {
  if (daysUntil < 0) return "overdue";
  if (daysUntil <= 30) return "critical";
  if (daysUntil <= 90) return "warning";
  return "ok";
}

/** Itens (CNH/CIN de motoristas + documentos da frota) vencendo dentro da janela. */
export async function getExpiringItems(orgId: string, withinDays = 90, reference = new Date()): Promise<ExpiringItem[]> {
  const items: ExpiringItem[] = [];
  const consider = (item: Omit<ExpiringItem, "daysUntil" | "level" | "expiresAt">, date: Date) => {
    const daysUntil = Math.floor((date.getTime() - reference.getTime()) / 86_400_000);
    if (daysUntil > withinDays) return;
    items.push({ ...item, expiresAt: date.toISOString(), daysUntil, level: expiryLevel(daysUntil) });
  };

  for (const m of await db.listMotoristas(orgId)) {
    if (!m.validade) continue;
    const date = parseDate(m.validade);
    if (!date) continue;
    consider({ kind: "motorista", id: m.id, nome: m.nome, documento: m.documento, validade: m.validade }, date);
  }

  for (const d of await db.listFleetDocuments(orgId)) {
    const date = parseDate(d.validUntil);
    if (!date) continue;
    consider({ kind: "documento", id: d.id, nome: d.title, documento: d.kind, validade: d.validUntil }, date);
  }

  return items.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function expirySummary(items: ExpiringItem[]): { overdue: number; critical: number; warning: number } {
  return {
    overdue: items.filter((i) => i.level === "overdue").length,
    critical: items.filter((i) => i.level === "critical").length,
    warning: items.filter((i) => i.level === "warning").length,
  };
}
