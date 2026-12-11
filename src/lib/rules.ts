/**
 * Regras de negócio de validação — 100% no servidor.
 * O sistema do cliente é quem decide; aqui só extraímos e conferimos.
 */

export interface FieldMap {
  [key: string]: unknown;
}

function compactKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number") return String(value);
  return null;
}

/** Busca campo por alias, tolerando variações snake_case/compactas do catálogo VIO. */
export function pickField(fields: FieldMap, aliases: readonly string[]): string | null {
  const compact = new Map<string, unknown>();
  for (const [key, value] of Object.entries(fields)) compact.set(compactKey(key), value);

  for (const alias of aliases) {
    const direct = fields[alias];
    const directString = asString(direct);
    if (directString) return directString;

    const compactValue = asString(compact.get(compactKey(alias)));
    if (compactValue) return compactValue;
  }
  return null;
}

/** Converte "dd/mm/yyyy", "yyyy-mm-dd" ou "ddmmyyyy" para Date (UTC meia-noite). */
export function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const cleaned = value.trim();

  const dmy = cleaned.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmy) return new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])));

  const iso = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));

  const compact = cleaned.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (compact) return new Date(Date.UTC(Number(compact[3]), Number(compact[2]) - 1, Number(compact[1])));

  return null;
}

export function ageFromDate(birthDate: Date, reference = new Date()): number {
  let age = reference.getUTCFullYear() - birthDate.getUTCFullYear();
  const monthDiff = reference.getUTCMonth() - birthDate.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && reference.getUTCDate() < birthDate.getUTCDate())) age -= 1;
  return age;
}

export function isValidCpf(cpf: string | null): boolean {
  if (!cpf) return false;
  const digits = cpf.replace(/\D/g, "");
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  const calc = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return calc(9) === Number(digits[9]) && calc(10) === Number(digits[10]);
}

/** Placa brasileira: antiga ABC1234 ou Mercosul ABC1D23. */
export function isValidPlaca(placa: string | null): boolean {
  if (!placa) return false;
  const normalized = placa.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return /^[A-Z]{3}\d{4}$/.test(normalized) || /^[A-Z]{3}\d{1}[A-Z]\d{2}$/.test(normalized);
}

export function normalizePlaca(placa: string): string {
  return placa.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

/** Resultado de uma validação de motorista (CNH/CIN). */
export interface MotoristaValidation {
  nome: string | null;
  cpf: string | null;
  dataNascimento: string | null;
  documento: string | null;
  tipoDocumento: "cnh" | "cin" | "outro";
  categoria: string | null;
  validade: string | null;
  idade: number | null;
  problemas: string[];
}

const CNH_ALIASES = {
  nome: ["nome", "nome_completo", "nome_condutor", "full_name"],
  cpf: ["cpf"],
  nascimento: ["data_nascimento", "nascimento", "dataNascimento", "dt_nascimento", "birth_date"],
  registro: ["registro", "registro_cnh", "numero_registro", "numero_cnh"],
  categoria: ["categoria", "categoria_habilitacao"],
  validade: ["validade", "data_validade", "validade_cnh", "data_expiracao"],
};

export function validateMotorista(fields: FieldMap, templateName?: string): MotoristaValidation {
  const template = (templateName || "").toLowerCase();
  const tipoDocumento: MotoristaValidation["tipoDocumento"] = template.includes("cin")
    ? "cin"
    : template.includes("cnh")
      ? "cnh"
      : "outro";

  const nome = pickField(fields, CNH_ALIASES.nome);
  const cpf = pickField(fields, CNH_ALIASES.cpf);
  const nascimentoRaw = pickField(fields, CNH_ALIASES.nascimento);
  const documento = pickField(fields, CNH_ALIASES.registro);
  const categoria = pickField(fields, CNH_ALIASES.categoria);
  const validade = pickField(fields, CNH_ALIASES.validade);

  const problemas: string[] = [];
  const nascimento = parseDate(nascimentoRaw);
  const idade = nascimento ? ageFromDate(nascimento) : null;

  const minAge = Number.parseInt(process.env.MIN_DRIVER_AGE || "18", 10);
  if (!nome) problemas.push("Nome não encontrado no documento");
  if (!cpf) problemas.push("CPF não encontrado no documento");
  else if (!isValidCpf(cpf)) problemas.push("CPF inválido (dígitos verificadores)");
  if (!nascimento) problemas.push("Data de nascimento não reconhecida");
  else if (idade !== null && idade < minAge) problemas.push(`Idade mínima de ${minAge} anos não atingida (atual: ${idade})`);

  if (validade) {
    const validadeDate = parseDate(validade);
    if (validadeDate && validadeDate.getTime() < Date.now()) {
      problemas.push(`Documento vencido em ${validade}`);
    }
  }

  return {
    nome,
    cpf,
    dataNascimento: nascimentoRaw,
    documento,
    tipoDocumento,
    categoria,
    validade,
    idade,
    problemas,
  };
}

/** Resultado de uma validação de veículo (CRLV-e). */
export interface VeiculoValidation {
  placa: string | null;
  renavam: string | null;
  chassi: string | null;
  marcaModelo: string | null;
  anoFabricacao: string | null;
  cor: string | null;
  proprietario: string | null;
  placaConfere: boolean;
  problemas: string[];
}

const CRLV_ALIASES = {
  placa: ["placa"],
  renavam: ["renavam"],
  chassi: ["chassi", "numero_chassi"],
  marcaModelo: ["marca_modelo", "marca_modelo_versao", "marca", "modelo"],
  ano: ["ano_fabricacao", "ano_fabricacao_modelo", "ano", "ano_modelo"],
  cor: ["cor", "cor_predominante"],
  proprietario: ["proprietario", "nome_proprietario", "proprietario_veiculo"],
};

export function validateVeiculo(fields: FieldMap, placaInformada?: string): VeiculoValidation {
  const placa = pickField(fields, CRLV_ALIASES.placa);
  const renavam = pickField(fields, CRLV_ALIASES.renavam);
  const chassi = pickField(fields, CRLV_ALIASES.chassi);
  const marcaModelo = pickField(fields, CRLV_ALIASES.marcaModelo);
  const anoFabricacao = pickField(fields, CRLV_ALIASES.ano);
  const cor = pickField(fields, CRLV_ALIASES.cor);
  const proprietario = pickField(fields, CRLV_ALIASES.proprietario);

  const problemas: string[] = [];

  if (!placa) problemas.push("Placa não encontrada no documento");
  else if (!isValidPlaca(placa)) problemas.push("Placa em formato não reconhecido");

  if (!renavam) problemas.push("Renavam não encontrado no documento");
  if (!proprietario) problemas.push("Proprietário não encontrado no documento");

  let placaConfere = true;
  if (placaInformada && placa) {
    placaConfere = normalizePlaca(placaInformada) === normalizePlaca(placa);
    if (!placaConfere) problemas.push(`Placa informada (${placaInformada}) difere do documento (${placa})`);
  }

  return { placa, renavam, chassi, marcaModelo, anoFabricacao, cor, proprietario, placaConfere, problemas };
}
