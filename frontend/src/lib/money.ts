const brlFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

/**
 * Converte uma string decimal (ex.: "29.90" ou "29,90") em centavos inteiros.
 * Retorna null se o valor não for um número decimal não-negativo com até 2 casas.
 */
export function decimalStringToCents(value: string | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const normalized = value.trim().replace(/\s+/g, "").replace(",", ".");
  if (!normalized) {
    return null;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const [wholePart, fracPart = ""] = normalized.split(".");
  const whole = Number.parseInt(wholePart, 10);
  const cents = Number.parseInt(fracPart.padEnd(2, "0"), 10);
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(cents)) {
    return null;
  }
  return whole * 100 + cents;
}

/**
 * Converte centavos inteiros para string decimal no formato exigido pela API ("12.50").
 */
export function centsToDecimalString(cents: number): string {
  const safe = Math.max(0, Math.round(cents));
  const whole = Math.floor(safe / 100);
  const rem = safe % 100;
  return `${whole}.${String(rem).padStart(2, "0")}`;
}

/**
 * Normaliza entrada do usuário ("29,90" ou "29.90") para string decimal ("29.90").
 * Retorna null se for inválida ou negativa.
 */
export function parseUserMoneyInput(raw: string): string | null {
  const cents = decimalStringToCents(raw);
  if (cents === null) {
    return null;
  }
  return centsToDecimalString(cents);
}

export function sumDecimalStrings(values: Array<string | null | undefined>): string {
  let total = 0;
  for (const v of values) {
    const cents = decimalStringToCents(v ?? "0");
    if (cents !== null) {
      total += cents;
    }
  }
  return centsToDecimalString(total);
}

export function multiplyDecimalString(unitPrice: string, quantity: number): string {
  const cents = decimalStringToCents(unitPrice) ?? 0;
  return centsToDecimalString(cents * Math.max(0, Math.trunc(quantity)));
}

export function subtractCents(a: string, b: string): number {
  const ca = decimalStringToCents(a) ?? 0;
  const cb = decimalStringToCents(b) ?? 0;
  return ca - cb;
}

export function formatBRL(value: string | number | null | undefined): string {
  if (typeof value === "number") {
    return brlFormatter.format(value / 100);
  }
  const cents = decimalStringToCents(value);
  if (cents === null) {
    return brlFormatter.format(0);
  }
  return brlFormatter.format(cents / 100);
}

export function formatInputBRL(value: string | null | undefined): string {
  const cents = decimalStringToCents(value);
  if (cents === null) {
    return "";
  }
  return centsToDecimalString(cents).replace(".", ",");
}

/**
 * Máscara de dinheiro estilo app de banco (digitação dos centavos para a esquerda).
 * Ex.: "1" -> "0,01", "10" -> "0,10", "100" -> "1,00", "1000" -> "10,00".
 */
export function formatBankMoneyInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 9);
  if (!digits) {
    return "0,00";
  }
  const cents = Number.parseInt(digits, 10);
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    return "0,00";
  }
  return centsToDecimalString(cents).replace(".", ",");
}
