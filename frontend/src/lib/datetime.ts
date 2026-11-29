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
