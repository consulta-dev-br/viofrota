/**
 * Cliente da API recall.consulta.dev.br (base Procon-SP transformada em API).
 * Contrato real (verificado em 12/12/2026):
 *   POST {RECALL_API_URL}/api/v1/recall/check  {vin?, brand?, model?, modelYear?}
 *   -> { success, data: { status, confidence, matches[], coverage, disclaimer } }
 * Falha de rede/upstream vira RecallClientError — o chamador trata como
 * dado insuficiente, NUNCA como "sem recall".
 */

export interface RecallMatch {
  level: number;
  confidence: string;
  reason: string;
  campaign: {
    id?: string;
    brand?: string;
    model?: string;
    manufacturerNotice?: string;
    sourceUrl?: string;
    yearsText?: string;
    affectedVehiclesText?: string;
  };
}

export interface RecallCheckResult {
  status: string;
  confidence: string;
  matches: RecallMatch[];
  coverage: {
    source?: string;
    sourceUrl?: string;
    baseVersion?: string;
    importedAt?: string;
    totalCampaignsInSource?: number;
    vehicleCampaigns?: number;
  };
  disclaimer?: string;
}

export class RecallClientError extends Error {
  constructor(
    public readonly code: "UPSTREAM_UNAVAILABLE" | "UPSTREAM_ERROR",
    message: string,
  ) {
    super(message);
  }
}

export interface RecallQuery {
  chassi?: string;
  marcaModelo?: string;
  anoFabricacao?: string;
}

export function parseBrandModel(marcaModelo?: string): { brand?: string; model?: string } {
  if (!marcaModelo?.trim()) return {};
  const parts = marcaModelo.split("/").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return { brand: parts[0], model: parts.slice(1).join(" / ") };
  const words = marcaModelo.trim().split(/\s+/);
  if (words.length >= 2) return { brand: words[0], model: words.slice(1).join(" ") };
  return { brand: words[0] };
}

const cache = new Map<string, { at: number; result: RecallCheckResult }>();
const CACHE_TTL_MS = 30 * 60 * 1000;

export function recallBaseUrl(): string {
  return (process.env.RECALL_API_URL || "https://recall.consulta.dev.br").replace(/\/+$/, "");
}

export async function checkRecall(query: RecallQuery): Promise<RecallCheckResult> {
  const { brand, model } = parseBrandModel(query.marcaModelo);
  const yearMatch = query.anoFabricacao?.match(/(\d{4})/);
  const body: Record<string, unknown> = {};
  if (query.chassi?.trim()) body.vin = query.chassi.trim().toUpperCase();
  if (brand) body.brand = brand;
  if (model) body.model = model;
  if (yearMatch) body.modelYear = Number(yearMatch[1]);

  const cacheKey = JSON.stringify(body);
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.result;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const apiKey = process.env.RECALL_API_KEY?.trim();
  if (apiKey) headers["X-API-Key"] = apiKey;

  let response: Response;
  try {
    response = await fetch(`${recallBaseUrl()}/api/v1/recall/check`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
  } catch {
    throw new RecallClientError("UPSTREAM_UNAVAILABLE", "API de recall indisponível");
  }

  if (!response.ok) {
    throw new RecallClientError("UPSTREAM_ERROR", `API de recall respondeu HTTP ${response.status}`);
  }
  const json = (await response.json().catch(() => null)) as { success?: boolean; data?: RecallCheckResult } | null;
  if (!json?.success || !json.data) {
    throw new RecallClientError("UPSTREAM_ERROR", "Resposta inválida da API de recall");
  }

  cache.set(cacheKey, { at: Date.now(), result: json.data });
  return json.data;
}

/** Contagens por confiança para as métricas do executor A052. */
export function recallCounts(result: RecallCheckResult): {
  confirmed: number;
  possible: number;
  total: number;
} {
  const matches = result.matches ?? [];
  return {
    confirmed: matches.filter((m) => m.confidence === "high" || m.confidence === "medium").length,
    possible: matches.filter((m) => m.confidence === "low").length,
    total: matches.length,
  };
}
