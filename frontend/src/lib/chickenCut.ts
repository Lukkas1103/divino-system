export type ChickenCut = "Inteiro" | "Cortado";

export function isChickenProduct(product: {
  tipo_estoque?: string | null;
  nome?: string | null;
}): boolean {
  if (product.tipo_estoque === "frango") {
    return true;
  }
  return Boolean(product.nome && product.nome.toLowerCase().includes("frango"));
}

export function buildChickenObservation(
  isChicken: boolean,
  cut: ChickenCut,
  extraNote: string
): string | null {
  const cleanNote = extraNote.trim();
  if (!isChicken) {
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
  const match = trimmed.match(/^(inteiro|cortado)(?:\s*(?:·|-|,|:|\|)\s*(.*))?$/i);
  if (!match) {
    return { cut: null, extraNote: trimmed };
  }
  const normalizedCut: ChickenCut =
    match[1].toLowerCase() === "cortado" ? "Cortado" : "Inteiro";
  return {
    cut: normalizedCut,
    extraNote: (match[2] ?? "").trim(),
  };
}
