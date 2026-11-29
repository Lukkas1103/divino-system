import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ClipboardList, Edit3, Plus, RefreshCw, User } from "lucide-react";
import { EmptyState, ErrorBanner } from "../components/States";
import {
  DeliveryBadge,
  getOriginLabel,
  OrderStatusBadge,
} from "../components/StatusBadge";
import { api, ApiError } from "../lib/api";
import { formatDateTimeBR, formatTimeBR } from "../lib/datetime";
import { formatBRL, subtractCents } from "../lib/money";
import type { OrderStatus, OrderSummary } from "../types/api";

const STATUS_TABS: Array<{ value: "" | OrderStatus; label: string }> = [
  { value: "", label: "Todos" },
  { value: "rascunho", label: "Rascunhos" },
  { value: "confirmado", label: "Confirmados" },
  { value: "em_preparacao", label: "Em preparo" },
  { value: "pronto", label: "Prontos" },
  { value: "saiu_para_entrega", label: "Em entrega" },
  { value: "concluido", label: "Concluídos" },
  { value: "cancelado", label: "Cancelados" },
];

function isEditableOrder(status: OrderStatus): boolean {
  return status !== "concluido" && status !== "cancelado";
}

export function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeStatus = (searchParams.get("status") as OrderStatus | null) ?? "";

  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.orders.list(activeStatus || undefined, 100);
      setOrders(data);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Erro ao carregar a lista de pedidos."
      );
    } finally {
      setLoading(false);
    }
  }, [activeStatus]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  function selectStatus(value: "" | OrderStatus) {
    if (!value) {
      setSearchParams({});
    } else {
      setSearchParams({ status: value });
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">Pedidos</h1>
          <p className="text-sm text-stone-600">
            Consulte e edite pedidos mesmo depois de confirmados.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50"
          >
            <RefreshCw className="h-4 w-4" />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => navigate("/pedidos/novo")}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#9A3412] px-4 py-2 text-sm font-bold text-white shadow-xs hover:bg-[#7C2D12]"
          >
            <Plus className="h-4 w-4" />
            Novo Pedido
          </button>
        </div>
      </div>

      {/* Filtros horizontais */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {STATUS_TABS.map((tab) => {
          const active = activeStatus === tab.value;
          return (
            <button
              key={tab.label}
              type="button"
              onClick={() => selectStatus(tab.value)}
              className={`min-h-10 shrink-0 rounded-full border px-4 py-1.5 text-sm font-semibold transition ${
                active
                  ? "border-[#9A3412] bg-[#9A3412] text-white"
                  : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadOrders()} /> : null}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-24 animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          title="Nenhum pedido encontrado"
          description="Não há pedidos com o filtro selecionado."
          icon={<ClipboardList className="h-8 w-8" />}
          action={
            <button
              type="button"
              onClick={() => navigate("/pedidos/novo")}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#9A3412] px-4 py-2.5 text-sm font-bold text-white"
            >
              <Plus className="h-4 w-4" />
              Registrar pedido
            </button>
          }
        />
      ) : (
        <>
          {/* Cards para celular/tablet */}
          <div className="space-y-3 lg:hidden">
            {orders.map((order) => {
              const remainingCents = subtractCents(order.valor_total, order.valor_pago);
              const items = order.itens ?? [];
              const editable = isEditableOrder(order.status);

              return (
                <div
                  key={order.id}
                  className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular-nums text-lg font-extrabold text-stone-900">
                        #{order.numero}
                      </span>
                      <OrderStatusBadge status={order.status} />
                      <DeliveryBadge type={order.tipo_entrega} />
                    </div>
                    <span className="tabular-nums text-base font-extrabold text-stone-900">
                      {formatBRL(order.valor_total)}
                    </span>
                  </div>

                  <p className="mt-1.5 flex items-center gap-1.5 text-sm font-bold text-stone-800">
                    <User className="h-3.5 w-3.5 text-[#9A3412]" />
                    {order.cliente_nome || "Sem cliente informado"}
                  </p>

                  {items.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                      {items.map((it) => (
                        <span
                          key={it.id}
                          className="rounded-lg bg-stone-100 px-2 py-0.5 font-semibold text-stone-800"
                        >
                          {it.quantidade}x {it.produto_nome}
                          {it.observacoes ? ` (${it.observacoes})` : ""}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
                    <span>
                      {getOriginLabel(order.origem)} · Criado em {formatDateTimeBR(order.criado_em)}
                    </span>
                    {order.horario_agendado ? (
                      <span className="font-semibold text-amber-900">
                        Agendado {formatTimeBR(order.horario_agendado)}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs">
                    {order.status !== "rascunho" && order.status !== "cancelado" ? (
                      <span
                        className={`tabular-nums font-bold ${
                          remainingCents <= 0 ? "text-emerald-700" : "text-amber-800"
                        }`}
                      >
                        {remainingCents <= 0
                          ? `Pago (${formatBRL(order.valor_pago)})`
                          : `Pago ${formatBRL(order.valor_pago)} · Falta ${formatBRL(remainingCents)}`}
                      </span>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-2">
                      {editable ? (
                        <Link
                          to={`/pedidos/${order.id}?editar=1`}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-bold text-[#9A3412]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Editar
                        </Link>
                      ) : null}
                      <Link
                        to={`/pedidos/${order.id}`}
                        className="inline-flex min-h-9 items-center rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-800"
                      >
                        Abrir
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tabela limpa para desktop */}
          <div className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs font-bold uppercase tracking-wider text-stone-600">
                <tr>
                  <th className="px-4 py-3">Pedido / Cliente</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Itens solicitados</th>
                  <th className="px-4 py-3">Entrega / Origem</th>
                  <th className="px-4 py-3">Agendamento</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Pago</th>
                  <th className="px-4 py-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {orders.map((order) => {
                  const items = order.itens ?? [];
                  const editable = isEditableOrder(order.status);

                  return (
                    <tr key={order.id} className="hover:bg-orange-50/30">
                      <td className="px-4 py-3.5">
                        <p className="tabular-nums font-extrabold text-stone-900">
                          #{order.numero}
                        </p>
                        <p className="text-xs font-semibold text-stone-700">
                          {order.cliente_nome || "Sem cliente"}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {formatDateTimeBR(order.criado_em)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <OrderStatusBadge status={order.status} />
                      </td>
                      <td className="px-4 py-3.5">
                        {items.length === 0 ? (
                          <span className="text-xs text-stone-400">Sem itens</span>
                        ) : (
                          <ul className="space-y-1 text-xs">
                            {items.map((it) => (
                              <li key={it.id} className="text-stone-800">
                                <strong>{it.quantidade}x</strong> {it.produto_nome}
                                {it.observacoes ? (
                                  <span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 font-bold text-[#9A3412]">
                                    {it.observacoes}
                                  </span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <DeliveryBadge type={order.tipo_entrega} />
                          <span className="text-xs text-stone-600">
                            {getOriginLabel(order.origem)}
                          </span>
                        </div>
                        {order.tipo_entrega === "delivery" ? (
                          <p className="mt-1 text-xs text-stone-500">
                            Taxa: <strong className="tabular-nums">{formatBRL(order.taxa_entrega)}</strong>
                          </p>
                        ) : null}
                        {order.endereco_entrega ? (
                          <p className="mt-0.5 max-w-xs truncate text-xs text-stone-500">
                            {order.endereco_entrega}
                          </p>
                        ) : null}
                      </td>
                      <td className="tabular-nums px-4 py-3.5 text-stone-700">
                        {order.horario_agendado ? formatTimeBR(order.horario_agendado) : "Imediato"}
                      </td>
                      <td className="tabular-nums px-4 py-3.5 text-right font-bold text-stone-900">
                        {formatBRL(order.valor_total)}
                      </td>
                      <td className="tabular-nums px-4 py-3.5 text-right text-stone-700">
                        {formatBRL(order.valor_pago)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {editable ? (
                            <Link
                              to={`/pedidos/${order.id}?editar=1`}
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-bold text-[#9A3412] hover:bg-orange-100"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Editar
                            </Link>
                          ) : null}
                          <Link
                            to={`/pedidos/${order.id}`}
                            className="inline-flex min-h-9 items-center rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-800 hover:border-[#9A3412] hover:text-[#9A3412]"
                          >
                            Abrir
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
