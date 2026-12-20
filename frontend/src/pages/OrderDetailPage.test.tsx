import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../context/ToastContext";
import { api } from "../lib/api";
import { CHICKEN_PRODUCT_ID } from "../lib/chickenSides";
import type { OrderDetail, Payment } from "../types/api";
import { OrderDetailPage } from "./OrderDetailPage";

const timestamp = "2026-12-20T10:00:00-03:00";
const orderId = "test-order";
const itemId = "test-item";

function mockOrder() {
  const order: OrderDetail = {
    id: orderId,
    numero: 34,
    cliente_id: null,
    cliente_nome: "Cliente fictício",
    origem: "presencial",
    tipo_entrega: "retirada",
    status: "confirmado",
    endereco_entrega: null,
    horario_agendado: null,
    taxa_entrega: "0.00",
    valor_total: "44.90",
    valor_estimado: "44.90",
    valor_pago: "0.00",
    observacoes: null,
    criado_em: timestamp,
    confirmado_em: timestamp,
    inicio_preparacao_em: null,
    cancelado_em: null,
    itens: [{
      id: itemId,
      pedido_id: orderId,
      produto_id: CHICKEN_PRODUCT_ID,
      produto_nome: "Frango Assado",
      quantidade: 1,
      preco_unitario: "44.90",
      com_acompanhamentos: true,
      observacoes: "Cortado",
      reserva_status: null,
      quantidade_reservada: null,
    }],
    pagamentos: [],
  };
  vi.spyOn(api.orders, "get").mockImplementation(async () => structuredClone(order));
  vi.spyOn(api.products, "list").mockResolvedValue([{
    id: CHICKEN_PRODUCT_ID,
    nome: "Frango Assado",
    descricao: null,
    preco: "44.90",
    tipo_estoque: "frango",
    ativo: true,
    criado_em: timestamp,
  }]);
  vi.spyOn(api.customers, "list").mockResolvedValue([]);
  return order;
}

function renderOrder() {
  return render(
    <MemoryRouter initialEntries={[`/pedidos/${orderId}`]}>
      <ToastProvider>
        <Routes>
          <Route path="/pedidos/:id" element={<OrderDetailPage />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe("Order payment suggestion", () => {
  afterEach(() => vi.restoreAllMocks());

  it("tracks quantity and accompaniment changes without reloading the page", async () => {
    const order = mockOrder();
    const updateItem = vi.spyOn(api.orders, "updateItem").mockImplementation(async (_id, _itemId, input) => {
      const item = order.itens[0];
      if (input.quantidade !== undefined) {
        item.quantidade = input.quantidade;
        order.valor_total = "89.80";
      }
      if (input.com_acompanhamentos === false) {
        item.com_acompanhamentos = false;
        item.preco_unitario = "38.00";
        order.valor_total = "76.00";
      }
      return structuredClone(item);
    });
    const user = userEvent.setup();
    renderOrder();
    const field = await screen.findByLabelText("Valor (R$)");
    expect(field).toHaveValue("44,90");

    await user.click(screen.getByRole("button", { name: "+" }));
    await waitFor(() => expect(field).toHaveValue("89,80"));

    await user.click(screen.getByRole("button", { name: "Alterar corte/obs." }));
    await user.click(screen.getByRole("checkbox", { name: "+ Batata + Farofa" }));
    await user.click(screen.getByRole("button", { name: "Salvar item" }));
    await waitFor(() => expect(field).toHaveValue("76,00"));
    expect(updateItem).toHaveBeenCalledWith(orderId, itemId, expect.objectContaining({
      com_acompanhamentos: false,
    }));
  });

  it("allows a manually entered partial payment and suggests the new balance afterwards", async () => {
    const order = mockOrder();
    const createPayment = vi.spyOn(api.payments, "create").mockImplementation(async (_id, input) => {
      const payment: Payment = {
        id: "test-payment",
        pedido_id: orderId,
        forma: input.forma,
        valor: input.valor,
        status: "confirmado",
        pago_em: timestamp,
        criado_em: timestamp,
      };
      order.valor_pago = payment.valor;
      order.pagamentos.push(payment);
      return payment;
    });
    const user = userEvent.setup();
    renderOrder();
    const field = await screen.findByLabelText("Valor (R$)");
    await user.clear(field);
    expect(field).toHaveValue("0,00");
    await user.type(field, "1000");
    await user.click(screen.getByRole("button", { name: "Dinheiro" }));
    expect(field).toHaveValue("10,00");
    await user.click(screen.getByRole("button", { name: "Registrar pagamento" }));

    expect(createPayment).toHaveBeenCalledWith(orderId, {
      forma: "dinheiro",
      valor: "10.00",
      confirmado: true,
    });
    await waitFor(() => expect(field).toHaveValue("34,90"));
  });
});
