import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../context/ToastContext";
import { DashboardPage } from "../pages/DashboardPage";
import { LoginPage } from "../pages/LoginPage";
import { NewOrderPage } from "../pages/NewOrderPage";
import { analyzeOrderPendency } from "../pages/OrdersPage";
import { QueuePage } from "../pages/QueuePage";
import { StockPage } from "../pages/StockPage";
import { api } from "../lib/api";
import {
  buildChickenObservation,
  getInitialCut,
  getProductCutRule,
  parseChickenObservation,
} from "../lib/chickenCut";
import { isOrderDueForPrep } from "../components/PrepAlarmMonitor";
import { buildDailyReportData } from "../lib/dailyReportPdf";
import { buildJumaDeliveryCopy, buildWhatsAppUrl } from "../lib/whatsapp";

const mockLogin = vi.fn();

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    userId: "11111111-1111-1111-1111-111111111111",
    isAuthenticated: false,
    isLoading: false,
    isOnline: true,
    login: mockLogin,
    logout: vi.fn(),
  }),
}));

describe("Operational pages", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockLogin.mockReset();
  });

  it("submits shop credentials on LoginPage", async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/E-mail da loja/i), "loja@frangueira.com");
    await user.type(screen.getByLabelText(/Senha/i), "segredo123");
    await user.click(screen.getByRole("button", { name: /Entrar no sistema/i }));

    expect(mockLogin).toHaveBeenCalledWith("loja@frangueira.com", "segredo123");
  });

  it("shows chicken sides beside the price before adding the item", async () => {
    vi.spyOn(api.products, "list").mockResolvedValueOnce([{
      id: "1a45100d-f496-48a7-b2b5-3fd138ab6924",
      nome: "Frango Assado",
      descricao: null,
      preco: "44.90",
      tipo_estoque: "frango",
      ativo: true,
      criado_em: "2026-11-30T12:00:00-03:00",
    }]);
    vi.spyOn(api.stock, "list").mockResolvedValueOnce([]);
    vi.spyOn(api.customers, "list").mockResolvedValueOnce([]);
    const user = userEvent.setup();
    render(<MemoryRouter><ToastProvider><NewOrderPage /></ToastProvider></MemoryRouter>);
    const sides = await screen.findByLabelText("+ Batata + Farofa");
    expect(sides).toBeChecked();
    expect(screen.getByText("R$ 44,90")).toBeInTheDocument();
    await user.click(sides);
    expect(screen.getByText("R$ 38,00")).toBeInTheDocument();
  });

  it("renders chicken KPIs and open queue on DashboardPage", async () => {
    vi.spyOn(api, "dashboard").mockResolvedValueOnce({
      pedidos_abertos: [{ status: "confirmado", quantidade: 3 }],
      frangos: { congelados: 50, frangueira: 20, reservados: 4, sem_reserva: 16 },
    });
    vi.spyOn(api, "queue").mockResolvedValueOnce([
      {
        id: "ord-1",
        numero: 102,
        tipo_entrega: "delivery",
        status: "confirmado",
        horario_agendado: "2026-11-29T15:00:00-03:00",
        horario_previsto_preparacao: "2026-11-29T14:30:00-03:00",
        endereco_entrega: "Rua das Flores, 45",
        observacoes: "Sem farofa",
      },
    ]);

    render(
      <MemoryRouter>
        <ToastProvider>
          <DashboardPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("50")).toBeInTheDocument());
    expect(screen.getByText("20")).toBeInTheDocument();
    expect(screen.getByText("16")).toBeInTheDocument();
    expect(screen.getByText("#102")).toBeInTheDocument();
    expect(screen.getByText("Rua das Flores, 45")).toBeInTheDocument();
  });

  it("enforces congelado -> frangueira on Abastecer Frangueira in StockPage", async () => {
    vi.spyOn(api, "stock", "get").mockReturnValue({
      list: vi.fn().mockResolvedValue([]),
      movements: vi.fn().mockResolvedValue([]),
      move: vi.fn().mockResolvedValue({
        id: "mov-1",
        produto_id: "prod-1",
        origem: "congelado",
        destino: "frangueira",
        quantidade: 10,
        tipo: "transferencia",
        pedido_id: null,
        motivo: null,
        criado_em: "2026-11-29T12:00:00-03:00",
      }),
      zero: vi.fn().mockResolvedValue({
        itens_zerados: 0,
        unidades_removidas: 0,
        unidades_mantidas_por_reserva: 0,
      }),
    });
    vi.spyOn(api.products, "list").mockResolvedValueOnce([
      {
        id: "prod-1",
        nome: "Frango Assado",
        descricao: null,
        preco: "45.00",
        tipo_estoque: "frango",
        ativo: true,
        criado_em: "2026-11-29T10:00:00-03:00",
      },
      {
        id: "old-combo",
        nome: "Frango Assado + Farofa + Batata",
        descricao: null,
        preco: "44.90",
        tipo_estoque: "frango",
        ativo: false,
        criado_em: "2026-11-29T10:00:00-03:00",
      },
    ]);

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ToastProvider>
          <StockPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Abastecer Frangueira/i })).toBeEnabled()
    );
    await user.click(screen.getByRole("button", { name: /Abastecer Frangueira/i }));
    expect(screen.queryByRole("option", { name: /Frango Assado \+ Farofa/ })).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Quantidade/i));
    await user.type(screen.getByLabelText(/Quantidade/i), "10");
    await user.click(screen.getByRole("button", { name: /Confirmar movimentação/i }));

    await waitFor(() =>
      expect(api.stock.move).toHaveBeenCalledWith({
        produto_id: "prod-1",
        origem: "congelado",
        destino: "frangueira",
        quantidade: 10,
        tipo: "transferencia",
        motivo: null,
      })
    );
  });

  it("formats and parses Inteiro / Cortado chicken and sausage observations", () => {
    expect(buildChickenObservation(true, "Cortado", "")).toBe("Cortado");
    expect(buildChickenObservation(true, "Inteiro", "Bem passado")).toBe(
      "Inteiro · Bem passado"
    );
    expect(parseChickenObservation("Cortado · Sem farofa")).toEqual({
      cut: "Cortado",
      extraNote: "Sem farofa",
    });

    // Frango: obrigatório escolher (inicia null)
    expect(
      getProductCutRule({ nome: "Frango Assado", tipo_estoque: "frango" })
    ).toBe("mandatory");
    expect(
      getInitialCut({ nome: "Frango Assado", tipo_estoque: "frango" })
    ).toBeNull();

    // Linguiça: inteira por padrão
    expect(
      getProductCutRule({ nome: "Porção de Linguiça", tipo_estoque: "geral" })
    ).toBe("default_inteiro");
    expect(
      getInitialCut({ nome: "Porção de Linguiça", tipo_estoque: "geral" })
    ).toBe("Inteiro");

    // Outros itens: sem seletor Inteiro/Cortado
    expect(
      getProductCutRule({ nome: "Feijão Tropeiro", tipo_estoque: "geral" })
    ).toBe("none");
  });

  it("detects when a confirmed order reaches its preparation start time for the alarm", () => {
    const now = Date.parse("2026-11-29T19:30:00-03:00");
    expect(
      isOrderDueForPrep(
        {
          id: "1",
          numero: 10,
          tipo_entrega: "delivery",
          status: "confirmado",
          horario_agendado: "2026-11-29T20:00:00-03:00",
          horario_previsto_preparacao: "2026-11-29T19:30:00-03:00",
          endereco_entrega: "Rua A",
          observacoes: null,
        },
        now
      )
    ).toBe(true);

    expect(
      isOrderDueForPrep(
        {
          id: "2",
          numero: 11,
          tipo_entrega: "delivery",
          status: "confirmado",
          horario_agendado: "2026-11-29T20:30:00-03:00",
          horario_previsto_preparacao: "2026-11-29T20:00:00-03:00",
          endereco_entrega: "Rua B",
          observacoes: null,
        },
        now
      )
    ).toBe(false);
  });

  it("classifies active or unpaid orders into top cards and paid departed/concluded/cancelled orders into bottom list", () => {
    const baseOrder = {
      id: "o-1",
      numero: 1,
      cliente_id: null,
      origem: "presencial" as const,
      tipo_entrega: "delivery" as const,
      endereco_entrega: "Rua A, 10",
      horario_agendado: null,
      taxa_entrega: "5.00",
      valor_total: "50.00",
      observacoes: null,
      criado_em: "2026-11-29T20:00:00-03:00",
      confirmado_em: "2026-11-29T20:00:00-03:00",
      inicio_preparacao_em: null,
      cancelado_em: null,
    };

    // Confirmado (mesmo já pago) fica no card quadrado do topo esperando preparo
    expect(
      analyzeOrderPendency({
        ...baseOrder,
        status: "confirmado",
        valor_pago: "50.00",
      }).needsTopCard
    ).toBe(true);

    // Saiu para entrega MAS ainda falta pagamento -> fica no card quadrado do topo!
    const unpaidDeparted = analyzeOrderPendency({
      ...baseOrder,
      status: "saiu_para_entrega",
      valor_pago: "0.00",
    });
    expect(unpaidDeparted.needsTopCard).toBe(true);
    expect(unpaidDeparted.hasPaymentPending).toBe(true);

    // Saiu para entrega ou Concluído já quitado -> vai para a lista compacta abaixo!
    expect(
      analyzeOrderPendency({
        ...baseOrder,
        status: "saiu_para_entrega",
        valor_pago: "50.00",
      }).needsTopCard
    ).toBe(false);
    expect(
      analyzeOrderPendency({
        ...baseOrder,
        status: "concluido",
        valor_pago: "50.00",
      }).needsTopCard
    ).toBe(false);
    expect(
      analyzeOrderPendency({
        ...baseOrder,
        status: "cancelado",
        valor_pago: "0.00",
      }).needsTopCard
    ).toBe(false);

    // Concluído com Cartão na entrega (maquininha) ainda pendente -> fica no topo até confirmar!
    const pendingCardDelivery = analyzeOrderPendency({
      ...baseOrder,
      status: "concluido",
      valor_pago: "0.00",
      valor_cartao_pendente: "50.00",
    });
    expect(pendingCardDelivery.hasPendingDeliveryCard).toBe(true);
    expect(pendingCardDelivery.needsTopCard).toBe(true);
  });

  it("builds WhatsApp links and Juma delivery copy text", () => {
    expect(buildWhatsAppUrl("(22) 99999-1234")).toBe("https://wa.me/5522999991234");
    expect(buildWhatsAppUrl("5522999991234")).toBe("https://wa.me/5522999991234");
    expect(buildWhatsAppUrl("123")).toBeNull();

    const copy = buildJumaDeliveryCopy({
      id: "ord-9",
      numero: 42,
      cliente_nome: "Maria",
      cliente_telefone: "(22) 98888-7777",
      tipo_entrega: "delivery",
      status: "pronto",
      horario_agendado: null,
      horario_previsto_preparacao: null,
      endereco_entrega: "Rua das Dunas, 100",
      observacoes: "Portão azul",
      valor_total: "54.90",
      valor_pago: "0.00",
      valor_cartao_pendente: "54.90",
    });
    expect(copy).toContain("Pedido #42");
    expect(copy).toContain("LEVAR MAQUININHA");
    expect(copy).toContain("Rua das Dunas, 100");
  });

  it("shows low-stock alert on DashboardPage when frangueira <= 15 and congelados === 0", async () => {
    vi.spyOn(api, "dashboard").mockResolvedValueOnce({
      pedidos_abertos: [],
      frangos: { congelados: 0, frangueira: 12, reservados: 2, sem_reserva: 10 },
    });
    vi.spyOn(api, "queue").mockResolvedValueOnce([]);

    render(
      <MemoryRouter>
        <ToastProvider>
          <DashboardPage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() =>
      expect(screen.getByText(/Estoque de frangos baixo!/i)).toBeInTheDocument()
    );
  });

  it("renders full order details (customer, items, cut, delivery fee, total) on QueuePage", async () => {
    vi.spyOn(api, "queue").mockResolvedValueOnce([
      {
        id: "ord-2",
        numero: 2,
        origem: "whatsapp",
        cliente_nome: "Carlos Silva",
        cliente_telefone: "22999990000",
        tipo_entrega: "delivery",
        status: "em_preparacao",
        horario_agendado: "2026-11-29T20:00:00-03:00",
        horario_previsto_preparacao: "2026-11-29T19:30:00-03:00",
        endereco_entrega: "R. das Casuarinas, 2",
        observacoes: "Tocar campainha",
        taxa_entrega: "5.00",
        valor_total: "49.90",
        valor_pago: "49.90",
        itens: [
          {
            id: "it-1",
            pedido_id: "ord-2",
            produto_id: "prod-1",
            produto_nome: "Frango Assado + Farofa + Batata",
            quantidade: 1,
            preco_unitario: "44.90",
            com_acompanhamentos: null,
            observacoes: "Cortado",
            reserva_status: "consumida",
            quantidade_reservada: 1,
          },
        ],
      },
    ]);

    render(
      <MemoryRouter>
        <ToastProvider>
          <QueuePage />
        </ToastProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Carlos Silva")).toBeInTheDocument());
    expect(screen.getByText(/Frango Assado \+ Farofa \+ Batata/)).toBeInTheDocument();
    expect(screen.getByText("Cortado")).toBeInTheDocument();
    expect(screen.getByText(/R\. das Casuarinas, 2/)).toBeInTheDocument();
  });

  it("builds daily PDF report data sorted ascending by order number and separating chicken sides", () => {
    const report = buildDailyReportData(
      [
        {
          id: "o-2",
          numero: 5,
          cliente_id: null,
          cliente_nome: "João",
          origem: "whatsapp",
          tipo_entrega: "delivery",
          status: "cancelado",
          endereco_entrega: "Rua X",
          horario_agendado: null,
          taxa_entrega: "10.00",
          valor_total: "54.90",
          valor_pago: "0.00",
          observacoes: null,
          criado_em: "2026-12-06T12:00:00-03:00",
          confirmado_em: null,
          inicio_preparacao_em: null,
          cancelado_em: "2026-12-06T12:05:00-03:00",
          itens: [
            {
              id: "i-cancel",
              pedido_id: "o-2",
              produto_id: "1a45100d-f496-48a7-b2b5-3fd138ab6924",
              produto_nome: "Frango Assado",
              quantidade: 1,
              preco_unitario: "44.90",
              com_acompanhamentos: true,
              observacoes: "Inteiro",
              reserva_status: "cancelada",
              quantidade_reservada: 1,
            },
          ],
        },
        {
          id: "o-1",
          numero: 1,
          cliente_id: null,
          cliente_nome: "Ana",
          origem: "presencial",
          tipo_entrega: "retirada",
          status: "concluido",
          endereco_entrega: null,
          horario_agendado: null,
          taxa_entrega: "0.00",
          valor_total: "82.90",
          valor_pago: "82.90",
          observacoes: null,
          criado_em: "2026-12-06T11:00:00-03:00",
          confirmado_em: "2026-12-06T11:00:00-03:00",
          inicio_preparacao_em: "2026-12-06T11:01:00-03:00",
          cancelado_em: null,
          itens: [
            {
              id: "i-1",
              pedido_id: "o-1",
              produto_id: "1a45100d-f496-48a7-b2b5-3fd138ab6924",
              produto_nome: "Frango Assado",
              quantidade: 1,
              preco_unitario: "44.90",
              com_acompanhamentos: true,
              observacoes: "Cortado",
              reserva_status: "consumida",
              quantidade_reservada: 1,
            },
            {
              id: "i-2",
              pedido_id: "o-1",
              produto_id: "1a45100d-f496-48a7-b2b5-3fd138ab6924",
              produto_nome: "Frango Assado",
              quantidade: 1,
              preco_unitario: "38.00",
              com_acompanhamentos: false,
              observacoes: "Inteiro",
              reserva_status: "consumida",
              quantidade_reservada: 1,
            },
          ],
        },
      ],
      {
        data: "2026-12-06",
        total_pedidos: 1,
        total_vendido: "82.90",
        total_pix_confirmado: "44.90",
        total_cartao_confirmado: "0.00",
        total_dinheiro_confirmado: "38.00",
        total_cartao_pendente: "0.00",
        total_a_receber: "0.00",
        frangos_vendidos: 2,
      },
      "2026-12-06"
    );

    expect(report.dateBR).toBe("06/12/2026");
    expect(report.filename).toBe("fluxo-divino-frango-06-12-2026.pdf");
    expect(report.soldItems).toEqual([
      { label: "Frango Assado (c/ batata e farofa)", quantity: 1 },
      { label: "Frango Assado (sem batata e farofa)", quantity: 1 },
    ]);
    expect(report.rows.map((r) => r.numero)).toEqual([1, 5]);
    expect(report.rows[0].entrega).toBe("Retirada");
    expect(report.rows[1].entrega).toBe("Delivery");
    expect(report.valorDinheiro).toContain("38,00");
  });
});
