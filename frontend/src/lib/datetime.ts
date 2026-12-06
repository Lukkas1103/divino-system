export const SAO_PAULO_TIMEZONE = "America/Sao_Paulo";

function getPartsInSaoPaulo(date: Date): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  offset: string;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZoneName: "longOffset",
  });

  const parts = formatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const tzName = get("timeZoneName");
  const match = tzName.match(/GMT([+-]\d{2}:\d{2})/);
  const offset = match ? match[1] : "-03:00";

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") === "24" ? "00" : get("hour"),
    minute: get("minute"),
    offset,
  };
}

/**
 * Monta um ISO-8601 com fuso de America/Sao_Paulo para hoje no horário HH:MM.
 * Compatível com validate_schedule do backend.
 */
export function buildTodaySaoPauloISO(timeHHMM: string, referenceDate = new Date()): string | null {
  const trimmed = timeHHMM.trim();
  if (!/^\d{2}:\d{2}$/.test(trimmed)) {
    return null;
  }
  const [hh, mm] = trimmed.split(":").map(Number);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  const parts = getPartsInSaoPaulo(referenceDate);
  return `${parts.year}-${parts.month}-${parts.day}T${trimmed}:00${parts.offset}`;
}

export function extractTimeHHMM(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const parts = getPartsInSaoPaulo(date);
  return `${parts.hour}:${parts.minute}`;
}

export function formatTimeBR(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function minutesUntil(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) {
    return null;
  }
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) {
    return null;
  }
  return Math.round((target - now) / 60000);
}

/**
 * Retorna a data YYYY-MM-DD em America/Sao_Paulo deslocada por `offsetDays` (0 = hoje, -1 = ontem, etc.).
 */
export function getSaoPauloDateString(offsetDays = 0, referenceDate = new Date()): string {
  const parts = getPartsInSaoPaulo(referenceDate);
  const utcBase = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + offsetDays);
  const shifted = new Date(utcBase);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDateOnlyBR(yyyyMmDd: string): string {
  const match = yyyyMmDd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return yyyyMmDd;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Retorna HH:MM em America/Sao_Paulo somando `addMinutes` a partir de `referenceDate`.
 */
export function getSaoPauloTimePlusMinutes(addMinutes: number, referenceDate = new Date()): string {
  const target = new Date(referenceDate.getTime() + addMinutes * 60000);
  const parts = getPartsInSaoPaulo(target);
  return `${parts.hour}:${parts.minute}`;
}
