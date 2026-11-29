export type ChickenCut = "Inteiro" | "Cortado";
export type ProductCutRule = "mandatory" | "default_inteiro" | "none";

function normalizeName(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function getProductCutRule(product: {
  tipo_estoque?: string | null;
  nome?: string | null;
}): ProductCutRule {
  const norm = normalizeName(product.nome);
  if (product.tipo_estoque === "frango" || norm.includes("frango")) {
    return "mandatory";
  }
  if (norm.includes("linguica")) {
    return "default_inteiro";
  }
  return "none";
}

export function hasCutSelector(product: {
  tipo_estoque?: string | null;
  nome?: string | null;
}): boolean {
  return getProductCutRule(product) !== "none";
}

export function getInitialCut(product: {
  tipo_estoque?: string | null;
  nome?: string | null;
}): ChickenCut | null {
  const rule = getProductCutRule(product);
  if (rule === "default_inteiro") {
    return "Inteiro";
  }
  return null;
}

export function buildChickenObservation(
  hasCut: boolean,
  cut: ChickenCut | null,
  extraNote: string
): string | null {
  const cleanNote = extraNote.trim();
  if (!hasCut || !cut) {
    return cleanNote || null;
  }
  return cleanNote ? `${cut} · ${cleanNote}` : cut;
}

export function parseChickenObservation(obs: string | null | undefined): {
  cut: ChickenCut | null;
  extraNote: string;
} {
  if (!obs || !obs.trim()) {
    return { cut: null, extraNote: "" };
  }
  const trimmed = obs.trim();
  const match = trimmed.match(/^(inteiro|cortado|inteira|cortada)(?:\s*(?:·|-|,|:|\|)\s*(.*))?$/i);
  if (!match) {
    return { cut: null, extraNote: trimmed };
  }
  const word = match[1].toLowerCase();
  const normalizedCut: ChickenCut =
    word.startsWith("cortad") ? "Cortado" : "Inteiro";
  return {
    cut: normalizedCut,
    extraNote: (match[2] ?? "").trim(),
  };
}
