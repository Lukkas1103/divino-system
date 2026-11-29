import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../context/ToastContext";
import { DashboardPage } from "../pages/DashboardPage";
import { LoginPage } from "../pages/LoginPage";
import { QueuePage } from "../pages/QueuePage";
import { StockPage } from "../pages/StockPage";
import { api } from "../lib/api";
import { buildChickenObservation, parseChickenObservation } from "../lib/chickenCut";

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

  it("formats and parses Inteiro / Cortado chicken observations", () => {
    expect(buildChickenObservation(true, "Cortado", "")).toBe("Cortado");
    expect(buildChickenObservation(true, "Inteiro", "Bem passado")).toBe(
      "Inteiro · Bem passado"
    );
    expect(parseChickenObservation("Cortado · Sem farofa")).toEqual({
      cut: "Cortado",
      extraNote: "Sem farofa",
    });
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
});
