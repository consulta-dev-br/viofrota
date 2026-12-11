/**
 * Helpers para registrar a auditoria de consultas: extrai apenas strings
 * dos campos decodificados, com limites defensivos.
 */
export function toStringFields(fields: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(fields)) {
    if (count >= 64) break;
    if (typeof value === "string" && value.trim()) {
      out[key] = value.trim().slice(0, 4096);
      count += 1;
    } else if (typeof value === "number" || typeof value === "boolean") {
      out[key] = String(value);
      count += 1;
    }
  }
  return out;
}
