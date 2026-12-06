import { formatBRL, subtractCents } from "./money";
import type { QueueEntry } from "../types/api";

/**
 * Gera URL wa.me/55... para abrir conversa no WhatsApp com 1 toque.
 * Retorna null se o telefone não tiver dígitos suficientes.
 */
export function buildWhatsAppUrl(phone: string | null | undefined, text?: string): string | null {
  if (!phone) {
    return null;
  }
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) {
    return null;
  }
  const normalized = digits.startsWith("55") && digits.length >= 12 ? digits : `55${digits}`;
  const query = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${normalized}${query}`;
}

/**
 * Monta texto pronto para colar no app da Juma / enviar ao motoboy.
 */
export function buildJumaDeliveryCopy(entry: QueueEntry): string {
  const lines: string[] = [];
  lines.push(`Pedido #${entry.numero} — Divino Frango`);
  if (entry.cliente_nome) {
    lines.push(`Cliente: ${entry.cliente_nome}`);
  }
  if (entry.cliente_telefone) {
    lines.push(`Telefone: ${entry.cliente_telefone}`);
  }
  if (entry.endereco_entrega) {
    lines.push(`Endereço: ${entry.endereco_entrega}`);
  }

  const totalStr = entry.valor_total ?? "0.00";
  const paidStr = entry.valor_pago ?? "0.00";
  const pendingCardStr = entry.valor_cartao_pendente ?? "0.00";
  const remainingCents = Math.max(0, subtractCents(totalStr, paidStr));
  const pendingCardCents = subtractCents(pendingCardStr, "0.00");

  if (remainingCents <= 0) {
    lines.push("Pagamento: JÁ PAGO (não cobrar)");
  } else if (pendingCardCents > 0) {
    lines.push(`Pagamento: LEVAR MAQUININHA — cobrar ${formatBRL(pendingCardCents)} no cartão`);
  } else {
    lines.push(`Pagamento: Pendente (${formatBRL(remainingCents)})`);
  }

  if (entry.observacoes) {
    lines.push(`Obs.: ${entry.observacoes}`);
  }
  return lines.join("\n");
}
