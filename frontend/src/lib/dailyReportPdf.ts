import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { hasChickenSides } from "./chickenSides";
import { formatDateOnlyBR } from "./datetime";
import { formatBRL } from "./money";
import type { DailySummary, OrderSummary } from "../types/api";

export interface SoldItemSummary {
  label: string;
  quantity: number;
}

export interface DailyReportRow {
  numero: number;
  pedidoCliente: string;
  status: string;
  itensSolicitados: string;
  entrega: "Retirada" | "Delivery";
  pago: string;
}

export interface DailyReportData {
  dateBR: string;
  filename: string;
  soldItems: SoldItemSummary[];
  totalVendido: string;
  valorPix: string;
  valorCartao: string;
  valorDinheiro: string;
  rows: DailyReportRow[];
}

export function buildDailyReportData(
  orders: OrderSummary[],
  summary: DailySummary,
  dateYYYYMMDD: string
): DailyReportData {
  const dateBR = formatDateOnlyBR(dateYYYYMMDD);
  const safeFileDate = dateBR.replace(/\//g, "-");
  const filename = `fluxo-divino-frango-${safeFileDate}.pdf`;

  // Itens vendidos: apenas pedidos válidos (exclui cancelados e rascunhos)
  const itemCounts = new Map<string, number>();
  for (const order of orders) {
    if (order.status === "cancelado" || order.status === "rascunho") {
      continue;
    }
    for (const item of order.itens ?? []) {
      let label = item.produto_nome;
      if (hasChickenSides(item.produto_id) && typeof item.com_acompanhamentos === "boolean") {
        label = item.com_acompanhamentos
          ? `${item.produto_nome} (c/ batata e farofa)`
          : `${item.produto_nome} (sem batata e farofa)`;
      }
      itemCounts.set(label, (itemCounts.get(label) ?? 0) + item.quantidade);
    }
  }

  const soldItems: SoldItemSummary[] = Array.from(itemCounts.entries())
    .filter(([, qty]) => qty > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"))
    .map(([label, quantity]) => ({ label, quantity }));

  // Registros: concluídos e cancelados ordenados do menor número (#1) até o último
  const recordOrders = orders
    .filter((o) => o.status === "concluido" || o.status === "cancelado")
    .sort((a, b) => a.numero - b.numero);

  const rows: DailyReportRow[] = recordOrders.map((order) => {
    const cliente = order.cliente_nome?.trim() || "Sem cliente";
    const itemsText =
      (order.itens ?? []).length === 0
        ? "Sem itens"
        : (order.itens ?? [])
            .map((it) => {
              const parts: string[] = [`${it.quantidade}x ${it.produto_nome}`];
              if (it.observacoes) {
                parts.push(`(${it.observacoes})`);
              }
              if (
                hasChickenSides(it.produto_id) &&
                typeof it.com_acompanhamentos === "boolean"
              ) {
                parts.push(it.com_acompanhamentos ? "[c/ batata e farofa]" : "[s/ batata e farofa]");
              }
              return parts.join(" ");
            })
            .join("\n");

    return {
      numero: order.numero,
      pedidoCliente: `#${order.numero} - ${cliente}`,
      status: order.status === "cancelado" ? "Cancelado" : "Concluído",
      itensSolicitados: itemsText,
      entrega: order.tipo_entrega === "delivery" ? "Delivery" : "Retirada",
      pago: order.status === "cancelado" ? formatBRL("0.00") : formatBRL(order.valor_pago),
    };
  });

  return {
    dateBR,
    filename,
    soldItems,
    totalVendido: formatBRL(summary.total_vendido),
    valorPix: formatBRL(summary.total_pix_confirmado),
    valorCartao: formatBRL(summary.total_cartao_confirmado),
    valorDinheiro: formatBRL(summary.total_dinheiro_confirmado ?? "0.00"),
    rows,
  };
}

export function downloadDailyReportPdf(
  orders: OrderSummary[],
  summary: DailySummary,
  dateYYYYMMDD: string
): void {
  const data = buildDailyReportData(orders, summary, dateYYYYMMDD);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;

  // Cabeçalho centralizado
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(180, 30, 23);
  doc.text("Divino Frango", pageWidth / 2, 18, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(35, 18, 11);
  doc.text(`Fluxo do dia ${data.dateBR}`, pageWidth / 2, 25, { align: "center" });

  doc.setDrawColor(234, 88, 12);
  doc.setLineWidth(0.5);
  doc.line(marginX, 29, pageWidth - marginX, 29);

  let y = 37;

  // Itens Vendidos
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(35, 18, 11);
  doc.text("Itens Vendidos:", marginX, y);
  y += 6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  if (data.soldItems.length === 0) {
    doc.text("Nenhum item vendido neste dia.", marginX + 2, y);
    y += 6;
  } else {
    for (const item of data.soldItems) {
      doc.text(`${item.label}: ${item.quantity}`, marginX + 2, y);
      y += 5.5;
    }
  }

  y += 3;

  // Totais Financeiros
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(`Total Vendido: ${data.totalVendido}`, marginX, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Valor em Pix: ${data.valorPix}`, marginX, y);
  y += 5.5;
  doc.text(`Valor em Cartão: ${data.valorCartao}`, marginX, y);
  y += 5.5;
  doc.text(`Valor em Dinheiro: ${data.valorDinheiro}`, marginX, y);
  y += 4;

  // Linha divisória antes de Registros
  doc.setDrawColor(234, 88, 12);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 7;

  // Registros
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Registros:", marginX, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [["Pedido / Cliente", "Status", "Itens solicitados", "Entrega", "Pago"]],
    body:
      data.rows.length > 0
        ? data.rows.map((r) => [
            r.pedidoCliente,
            r.status,
            r.itensSolicitados,
            r.entrega,
            r.pago,
          ])
        : [["Nenhum pedido concluído ou cancelado neste dia.", "", "", "", ""]],
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [35, 18, 11],
      valign: "top",
    },
    headStyles: {
      fillColor: [180, 30, 23],
      textColor: [255, 255, 255],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [250, 247, 244],
    },
    columnStyles: {
      0: { cellWidth: 38 },
      1: { cellWidth: 22 },
      2: { cellWidth: "auto" },
      3: { cellWidth: 22 },
      4: { cellWidth: 24, halign: "right" },
    },
  });

  doc.save(data.filename);
}
