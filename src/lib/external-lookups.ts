import { isValidCnpj, normalizeCnpj, onlyAlphanumeric, onlyDigits } from "./br-docs";

/**
 * Consultas públicas de CEP/CNPJ sem chave de API, no servidor:
 * CEP via ViaCEP; CNPJ em cadeia CNPJa Open → OpenCNPJ → CNPJ.ws.
 * O retorno é padronizado; a tela preenche e o usuário revisa antes de salvar.
 */

export class ExternalLookupError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 7_000;
const MAX_BODY_BYTES = 512 * 1024;

function text(value: unknown): string | null {
  const normalized = String(value ?? "").trim();
  return normalized || null;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function arr(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter((i): i is Record<string, unknown> => !!i && typeof i === "object" && !Array.isArray(i))
    : [];
}

function formatPhone(ddd: unknown, phone: unknown): string | null {
  const d = onlyDigits(ddd as string);
  const p = onlyDigits(phone as string);
  if (!p) return null;
  return d ? `(${d}) ${p}` : p;
}

async function fetchJson(url: string): Promise<{ payload: Record<string, unknown>; elapsedMs: number }> {
  const startedAt = Date.now();
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: "application/json", "User-Agent": "viofrota External Lookup/1.0" },
  });
  const rawText = await response.text();
  if (rawText.length > MAX_BODY_BYTES) {
    throw new ExternalLookupError("Resposta do provedor excedeu o limite.", 502, "PROVIDER_TOO_LARGE");
  }
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const status = response.status === 404 ? 404 : response.status === 429 ? 429 : 502;
    throw new ExternalLookupError(
      response.status === 404
        ? "Documento não encontrado na base pública."
        : response.status === 429
          ? "Limite da API externa atingido. Aguarde e tente novamente."
          : "Não foi possível consultar a API externa agora.",
      status,
      `PROVIDER_HTTP_${response.status}`,
    );
  }
  return { payload, elapsedMs: Date.now() - startedAt };
}

export interface CepLookupResult {
  zipCode: string;
  cityCode: string | null;
  street: string;
  neighborhood: string;
  city: string;
  state: string;
  source: { provider: string; elapsedMs: number };
}

export async function lookupCep(cepInput: string): Promise<CepLookupResult> {
  const cep = onlyDigits(cepInput);
  if (cep.length !== 8) {
    throw new ExternalLookupError("Informe um CEP com 8 dígitos.", 400, "INVALID_CEP");
  }
  const { payload, elapsedMs } = await fetchJson(`https://viacep.com.br/ws/${cep}/json/`);
  if (payload.erro) {
    throw new ExternalLookupError("CEP não encontrado.", 404, "CEP_NOT_FOUND");
  }
  const ibge = text(payload.ibge);
  return {
    zipCode: text(payload.cep) || cep,
    cityCode: ibge && /^\d{7}$/.test(ibge) ? ibge : null,
    street: text(payload.logradouro) || "",
    neighborhood: text(payload.bairro) || "",
    city: text(payload.localidade) || "",
    state: text(payload.uf) || "",
    source: { provider: "ViaCEP", elapsedMs },
  };
}

export interface CnpjLookupResult {
  document: string;
  legalName: string | null;
  tradeName: string | null;
  phone: string | null;
  email: string | null;
  addressZipCode: string | null;
  addressStreet: string | null;
  addressNumber: string | null;
  addressComplement: string | null;
  addressDistrict: string | null;
  addressCity: string | null;
  addressState: string | null;
  registrationStatus: string | null;
  shareCapital: string | null;
  mainCnae: { code: string | null; description: string | null };
  source: { provider: string; elapsedMs: number };
}

function normalizeCnpja(payload: Record<string, unknown>, cnpj: string): CnpjLookupResult | null {
  const company = obj(payload.company);
  const address = obj(payload.address);
  const main = obj(payload.mainActivity);
  const legalName = text(company.name);
  const tradeName = text(payload.alias);
  if (!legalName && !tradeName) return null;
  const phones = arr(payload.phones).map((ph) => formatPhone(ph.area, ph.number)).filter(Boolean);
  const emails = arr(payload.emails).map((e) => text(e.address)).filter(Boolean);
  return {
    document: cnpj,
    legalName,
    tradeName,
    phone: phones[0] ?? null,
    email: emails[0] ?? null,
    addressZipCode: onlyDigits(text(address.zip)) || null,
    addressStreet: text(address.street),
    addressNumber: text(address.number),
    addressComplement: text(address.details),
    addressDistrict: text(address.district),
    addressCity: text(address.city),
    addressState: text(address.state),
    registrationStatus: text(obj(payload.status).text),
    shareCapital: text(company.equity),
    mainCnae: { code: text(main.id), description: text(main.text) },
    source: { provider: "CNPJa Open", elapsedMs: 0 },
  };
}

function normalizeOpenCnpj(payload: Record<string, unknown>, cnpj: string): CnpjLookupResult | null {
  const legalName = text(payload.razao_social);
  const tradeName = text(payload.nome_fantasia);
  if (!legalName && !tradeName) return null;
  const cnaes = arr(payload.cnaes);
  const principal = cnaes.find((a) => a.is_principal === true) ?? cnaes[0] ?? {};
  const phones = arr(payload.telefones)
    .filter((ph) => ph.is_fax !== true)
    .map((ph) => formatPhone(ph.ddd, ph.numero))
    .filter(Boolean);
  const street = [text(payload.tipo_logradouro), text(payload.logradouro)].filter(Boolean).join(" ");
  return {
    document: cnpj,
    legalName,
    tradeName,
    phone: phones[0] ?? null,
    email: text(payload.email),
    addressZipCode: onlyDigits(text(payload.cep)) || null,
    addressStreet: text(street),
    addressNumber: text(payload.numero),
    addressComplement: text(payload.complemento),
    addressDistrict: text(payload.bairro),
    addressCity: text(payload.municipio),
    addressState: text(payload.uf),
    registrationStatus: text(payload.situacao_cadastral),
    shareCapital: text(payload.capital_social),
    mainCnae: { code: text(principal.codigo) || text(payload.cnae_principal), description: text(principal.descricao) },
    source: { provider: "OpenCNPJ", elapsedMs: 0 },
  };
}

function normalizeCnpjWs(payload: Record<string, unknown>, cnpj: string): CnpjLookupResult | null {
  const est = obj(payload.estabelecimento);
  const cidade = obj(est.cidade);
  const estado = obj(est.estado);
  const atividade = obj(est.atividade_principal);
  const legalName = text(payload.razao_social);
  const tradeName = text(est.nome_fantasia);
  if (!legalName && !tradeName) return null;
  const street = [text(est.tipo_logradouro), text(est.logradouro)].filter(Boolean).join(" ");
  return {
    document: cnpj,
    legalName,
    tradeName,
    phone: formatPhone(est.ddd1, est.telefone1),
    email: text(est.email),
    addressZipCode: onlyDigits(text(est.cep)) || null,
    addressStreet: text(street),
    addressNumber: text(est.numero),
    addressComplement: text(est.complemento),
    addressDistrict: text(est.bairro),
    addressCity: text(cidade.nome) || text(est.cidade),
    addressState: text(estado.sigla) || text(est.estado),
    registrationStatus: text(est.situacao_cadastral),
    shareCapital: text(payload.capital_social),
    mainCnae: { code: text(atividade.subclasse) || text(est.cnae_fiscal), description: text(atividade.descricao) },
    source: { provider: "CNPJ.ws", elapsedMs: 0 },
  };
}

const CNPJ_PROVIDERS: Array<{
  label: string;
  url: (cnpj: string) => string;
  normalize: (payload: Record<string, unknown>, cnpj: string) => CnpjLookupResult | null;
}> = [
  { label: "CNPJa Open", url: (c) => `https://open.cnpja.com/office/${c}`, normalize: normalizeCnpja },
  { label: "OpenCNPJ", url: (c) => `https://api.opencnpj.org/${c}`, normalize: normalizeOpenCnpj },
  { label: "CNPJ.ws", url: (c) => `https://publica.cnpj.ws/cnpj/${c}`, normalize: normalizeCnpjWs },
];

export async function lookupCnpj(cnpjInput: string): Promise<CnpjLookupResult> {
  const cnpj = normalizeCnpj(cnpjInput) ?? "";
  if (cnpj.length !== 14 || !isValidCnpj(cnpj)) {
    throw new ExternalLookupError("CNPJ inválido.", 400, "INVALID_CNPJ");
  }

  let lastError: ExternalLookupError | null = null;
  let sawNotFound = false;

  for (const provider of CNPJ_PROVIDERS) {
    try {
      const { payload, elapsedMs } = await fetchJson(provider.url(encodeURIComponent(cnpj)));
      const normalized = provider.normalize(payload, cnpj);
      if (normalized) {
        normalized.source.elapsedMs = elapsedMs;
        return normalized;
      }
      sawNotFound = true;
    } catch (error) {
      if (error instanceof ExternalLookupError) {
        if (error.status === 404) {
          sawNotFound = true;
          continue;
        }
        lastError = error;
        continue;
      }
      lastError = new ExternalLookupError("Falha ao consultar API externa.", 502, "CNPJ_LOOKUP_FAILED");
    }
  }

  if (sawNotFound && !lastError) {
    throw new ExternalLookupError("CNPJ não encontrado na base pública.", 404, "CNPJ_NOT_FOUND");
  }
  throw lastError ?? new ExternalLookupError("CNPJ não encontrado na base pública.", 404, "CNPJ_NOT_FOUND");
}

export function normalizeCnpjInput(value: string): string {
  return onlyAlphanumeric(value).slice(0, 14);
}
