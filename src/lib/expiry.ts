import { db } from "./db";
import { parseDate } from "./rules";

export type ExpiryLevel = "overdue" | "critical" | "warning" | "ok";

export interface ExpiringItem {
  kind: "motorista";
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

/** Itens (CNH/CIN de motoristas) vencendo dentro da janela, do mais urgente primeiro. */
export async function getExpiringItems(orgId: string, withinDays = 90, reference = new Date()): Promise<ExpiringItem[]> {
  const items: ExpiringItem[] = [];
  for (const m of await await db.listMotoristas(orgId)) {
    if (!m.validade) continue;
    const date = parseDate(m.validade);
    if (!date) continue;
    const daysUntil = Math.floor((date.getTime() - reference.getTime()) / 86_400_000);
    if (daysUntil > withinDays) continue;
    items.push({
      kind: "motorista",
      id: m.id,
      nome: m.nome,
      documento: m.documento,
      validade: m.validade,
      expiresAt: date.toISOString(),
      daysUntil,
      level: expiryLevel(daysUntil),
    });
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
