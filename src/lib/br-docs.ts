export function onlyDigits(value: string | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

export function onlyAlphanumeric(value: string | null | undefined): string {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function normalizeCnpj(value: string | null | undefined): string | null {
  const normalized = onlyAlphanumeric(value).slice(0, 14);
  return normalized.length > 0 ? normalized : null;
}

export function isValidCnpj(value: string | null | undefined): boolean {
  const cnpj = onlyAlphanumeric(value);
  if (!cnpj) return true;
  if (cnpj.length !== 14) return false;
  if (!/^[A-Z0-9]{12}\d{2}$/.test(cnpj)) return false;
  if (/^([A-Z0-9])\1{11}\d{2}$/.test(cnpj)) return false;

  const checkDigit = (base: string, factors: number[]) => {
    const total = base.split("").reduce((sum, char, index) => sum + (char.charCodeAt(0) - 48) * factors[index], 0);
    const mod = total % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const first = checkDigit(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(cnpj.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(cnpj[12]) && second === Number(cnpj[13]);
}
