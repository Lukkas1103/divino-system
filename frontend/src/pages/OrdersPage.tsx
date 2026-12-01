import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  Bike,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  Edit3,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Store,
  User,
  UtensilsCrossed,
} from "lucide-react";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorBanner } from "../components/States";
import {
  DeliveryBadge,
  getOriginLabel,
  getPaymentMethodLabel,
  OrderStatusBadge,
} from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import { formatDateTimeBR, formatTimeBR } from "../lib/datetime";
import {
  centsToDecimalString,
  formatBRL,
  multiplyDecimalString,
  parseUserMoneyInput,
  subtractCents,
} from "../lib/money";
import type {
  DeliveryType,
  OrderStatus,
  OrderSummary,
  PaymentMethod,
} from "../types/api";

const STATUS_TABS: Array<{ value: "" | OrderStatus; label: string }> = [
  { value: "", label: "Todos" },
  { value: "rascunho", label: "Rascunhos" },
  { value: "confirmado", label: "Confirmados" },
  { value: "em_preparacao", label: "Em preparo" },
  { value: "pronto", label: "Prontos" },
  { value: "concluido", label: "Concluídos" },
  { value: "cancelado", label: "Cancelados" },
];

function isEditableOrder(status: OrderStatus): boolean {
  return status !== "concluido" && status !== "cancelado";
}

interface OrderPendency {
  hasPaymentPending: boolean;
  remainingCents: number;
  pendingCardCents: number;
  waitingPreparation: boolean;
  inKitchenOrReady: boolean;
  isDraft: boolean;
  missingAddress: boolean;
  needsTopCard: boolean;
  reasons: string[];
}

export function analyzeOrderPendency(order: OrderSummary): OrderPendency {
  const remainingCents =
    order.status === "cancelado"
      ? 0
      : Math.max(0, subtractCents(order.valor_total, order.valor_pago));
  const pendingCardCents = subtractCents(order.valor_cartao_pendente ?? "0.00", "0.00");
  const coveredByDeliveryCard =
    order.tipo_entrega === "delivery" &&
    pendingCardCents > 0 &&
    pendingCardCents >= remainingCents;
  const hasPaymentPending =
    order.status !== "cancelado" &&
    order.status !== "rascunho" &&
    remainingCents > 0 &&
    !coveredByDeliveryCard;
  const isDraft = order.status === "rascunho";
  const waitingPreparation = order.status === "confirmado";
  const inKitchenOrReady =
    order.status === "em_preparacao" || order.status === "pronto";
  const missingAddress =
    order.status !== "cancelado" &&
    order.tipo_entrega === "delivery" &&
    !(order.endereco_entrega ?? "").trim();

  const reasons: string[] = [];
  if (isDraft) {
    reasons.push("Rascunho aguardando confirmação");
  }
  if (waitingPreparation) {
    reasons.push("Aguardando início da preparação");
  }
  if (order.status === "em_preparacao") {
    reasons.push("Em preparo na frangueira");
  }
  if (order.status === "pronto") {
    reasons.push(
      order.tipo_entrega === "delivery"
        ? "Pronto aguardando saída para entrega"
        : "Pronto aguardando retirada no balcão"
    );
  }
  if (hasPaymentPending) {
    reasons.push(`Falta pagamento (${formatBRL(remainingCents)})`);
  }
  if (missingAddress) {
    reasons.push("Falta endereço de entrega");
  }

  // Fica em card quadrado no topo se ainda está na loja (rascunho, confirmado, em_preparacao, pronto)
  // OU se já saiu/concluiu mas ainda falta acertar pagamento ou endereço.
  const needsTopCard =
    isDraft ||
    waitingPreparation ||
    inKitchenOrReady ||
    hasPaymentPending ||
    missingAddress;

  return {
    hasPaymentPending,
    remainingCents,
    pendingCardCents,
    waitingPreparation,
    inKitchenOrReady,
    isDraft,
    missingAddress,
    needsTopCard,
    reasons,
  };
}

export function OrdersPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeStatus = (searchParams.get("status") as OrderStatus | null) ?? "";
  const [deliveryFilter, setDeliveryFilter] = useState<"all" | DeliveryType>("all");

  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal rápido de pagamento direto na tela de Pedidos
  const [payOrder, setPayOrder] = useState<OrderSummary | null>(null);
  const [payForma, setPayForma] = useState<PaymentMethod>("pix");
  const [payValor, setPayValor] = useState("");
  const [payConfirmado, setPayConfirmado] = useState(true);
  const [savingPayment, setSavingPayment] = useState(false);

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

  const counts = useMemo(() => {
    let delivery = 0;
    let retirada = 0;
    for (const o of orders) {
      if (o.tipo_entrega === "delivery") {
        delivery++;
      } else {
        retirada++;
      }
    }
    return { total: orders.length, delivery, retirada };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (deliveryFilter === "all") {
      return orders;
    }
    return orders.filter((o) => o.tipo_entrega === deliveryFilter);
  }, [orders, deliveryFilter]);

  const { topCardOrders, bottomListOrders } = useMemo(() => {
    const top: Array<{ order: OrderSummary; info: OrderPendency }> = [];
    const bottom: Array<{ order: OrderSummary; info: OrderPendency }> = [];
    for (const order of filteredOrders) {
      const info = analyzeOrderPendency(order);
      if (info.needsTopCard) {
        top.push({ order, info });
      } else {
        bottom.push({ order, info });
      }
    }
    return { topCardOrders: top, bottomListOrders: bottom };
  }, [filteredOrders]);

  function selectStatus(value: "" | OrderStatus) {
    if (!value) {
      setSearchParams({});
    } else {
      setSearchParams({ status: value });
    }
  }

  function openQuickPayment(order: OrderSummary, remainingCents: number) {
    setPayOrder(order);
    setPayForma("pix");
    setPayConfirmado(true);
    setPayValor(centsToDecimalString(remainingCents).replace(".", ","));
  }

  async function handleQuickPayment(event: FormEvent) {
    event.preventDefault();
    if (!payOrder) {
      return;
    }
    const decimal = parseUserMoneyInput(payValor);
    if (!decimal || decimal === "0.00") {
      showToast("Informe um valor válido maior que zero.", "error");
      return;
    }
    setSavingPayment(true);
    try {
      await api.payments.create(payOrder.id, {
        forma: payForma,
        valor: decimal,
        confirmado: payConfirmado,
      });
      setPayOrder(null);
      showToast(
        payConfirmado
          ? `Pagamento do pedido #${payOrder.numero} confirmado!`
          : `Cartão na entrega registrado para o pedido #${payOrder.numero}!`,
        "success"
      );
      await loadOrders();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Erro ao registrar pagamento.",
        "error"
      );
    } finally {
      setSavingPayment(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            Pedidos e Caixa
          </h1>
          <p className="text-sm text-stone-600">
            No topo ficam os pedidos em aberto ou com pendência (pagamento/preparo); abaixo, o histórico resolvido.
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
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 py-2 text-sm font-bold text-white shadow-xs hover:brightness-105"
          >
            <Plus className="h-4 w-4" />
            Novo Pedido
          </button>
        </div>
      </div>

      {/* Filtros por Status */}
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
                  ? "border-[#C8281E] bg-gradient-to-r from-[#C8281E] to-[#EA580C] text-white"
                  : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filtro rápido Delivery vs Retirada */}
      <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setDeliveryFilter("all")}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-1.5 text-sm font-bold transition ${
              deliveryFilter === "all"
                ? "border-[#C8281E] bg-gradient-to-r from-[#C8281E] to-[#EA580C] text-white shadow-sm"
                : "border-[#F4DFD1] bg-white text-stone-700 hover:bg-[#FFF5EC]"
            }`}
          >
            Todos ({counts.total})
          </button>
        <button
          type="button"
          onClick={() => setDeliveryFilter("delivery")}
          className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-1.5 text-sm font-bold transition ${
            deliveryFilter === "delivery"
              ? "border-amber-600 bg-amber-500 text-stone-950"
              : "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
          }`}
        >
          <Bike className="h-4 w-4" />
          Entrega / Delivery ({counts.delivery})
        </button>
        <button
          type="button"
          onClick={() => setDeliveryFilter("retirada")}
          className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-1.5 text-sm font-bold transition ${
            deliveryFilter === "retirada"
              ? "border-emerald-700 bg-emerald-700 text-white"
              : "border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100"
          }`}
        >
          <Store className="h-4 w-4" />
          Retirada na Loja ({counts.retirada})
        </button>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadOrders()} /> : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="h-52 animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          title="Nenhum pedido encontrado"
          description="Não há pedidos com os filtros selecionados."
          icon={<ClipboardList className="h-8 w-8" />}
          action={
            <button
              type="button"
              onClick={() => navigate("/pedidos/novo")}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 py-2.5 text-sm font-bold text-white"
            >
              <Plus className="h-4 w-4" />
              Registrar pedido
            </button>
          }
        />
      ) : (
        <div className="space-y-8">
          {/* SEÇÃO 1: CARDS QUADRADOS NO TOPO (Aguardando preparo, na loja ou com pendência de pagamento/dados) */}
          {topCardOrders.length > 0 ? (
            <section className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-100 text-xs font-extrabold text-amber-900">
                    {topCardOrders.length}
                  </span>
                  <h2 className="text-base font-extrabold text-stone-900">
                    Pedidos Ativos ou com Pendências (Pagamento / Preparo / Revisão)
                  </h2>
                </div>
                <p className="text-xs text-stone-500">
                  Assim que o pedido é pago e sai para entrega ou é concluído, ele desce para a lista abaixo.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {topCardOrders.map(({ order, info }) => {
                  const items = order.itens ?? [];
                  const editable = isEditableOrder(order.status);
                  const isDelivery = order.tipo_entrega === "delivery";

                  return (
                    <article
                      key={order.id}
                      className={`flex flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-[#F4DFD1] bg-white shadow-[0_2px_10px_-3px_rgba(154,42,18,0.06)] ${
                        isDelivery
                          ? "border-l-4 border-l-amber-500"
                          : "border-l-4 border-l-emerald-600"
                      }`}
                    >
                      <div>
                        {/* Faixa visual: DELIVERY vs RETIRADA */}
                        <div
                          className={`flex items-center justify-between px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider ${
                            isDelivery
                              ? "bg-gradient-to-r from-[#F5B82E] to-[#FDBA74] text-[#23120B]"
                              : "bg-gradient-to-r from-emerald-600 to-emerald-500 text-white"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {isDelivery ? (
                              <>
                                <Bike className="h-4 w-4" />
                                ENTREGA (DELIVERY)
                              </>
                            ) : (
                              <>
                                <Store className="h-4 w-4" />
                                RETIRADA NO BALCÃO
                              </>
                            )}
                          </span>
                          <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-bold text-stone-800">
                            {getOriginLabel(order.origem)}
                          </span>
                        </div>

                        <div className="space-y-3.5 p-5 pb-0">
                          {/* Topo: Número, Status, Data */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="tabular-nums text-xl font-extrabold text-stone-900">
                                #{order.numero}
                              </span>
                              <OrderStatusBadge status={order.status} />
                            </div>
                            <span className="tabular-nums text-xs font-medium text-stone-500">
                              {formatDateTimeBR(order.criado_em)}
                            </span>
                          </div>

                          {/* Checklist visual de Pendências deste pedido (diferencial em relação à Fila!) */}
                          <div className="flex flex-wrap gap-1.5">
                            {info.hasPaymentPending ? (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-extrabold text-amber-950">
                                <AlertCircle className="h-3.5 w-3.5 text-amber-700" />
                                Falta receber {formatBRL(info.remainingCents)}
                              </span>
                            ) : info.remainingCents > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-900">
                                <CreditCard className="h-3.5 w-3.5 text-sky-700" />
                                Cartão na entrega ({formatBRL(info.pendingCardCents)})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                                Pagamento quitado
                              </span>
                            )}

                            {info.waitingPreparation ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-900">
                                <Clock className="h-3.5 w-3.5" />
                                Esperando preparação
                              </span>
                            ) : null}

                            {info.missingAddress ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-900">
                                <AlertCircle className="h-3.5 w-3.5" />
                                Sem endereço
                              </span>
                            ) : null}
                          </div>

                          {/* Cliente */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-3.5 py-2.5 text-sm">
                            <div className="flex items-center gap-2 font-bold text-stone-900">
                              <User className="h-4 w-4 text-[#C8281E]" />
                              <span>{order.cliente_nome || "Cliente não informado"}</span>
                            </div>
                            {order.cliente_telefone ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600">
                                <Phone className="h-3.5 w-3.5" />
                                {order.cliente_telefone}
                              </span>
                            ) : null}
                          </div>

                          {/* Horário Agendado */}
                          <div className="flex flex-wrap gap-2 text-xs">
                            <div className="inline-flex items-center gap-1.5 rounded-lg bg-stone-100 px-2.5 py-1 text-stone-800">
                              <Clock className="h-3.5 w-3.5 text-stone-500" />
                              <span>Horário:</span>
                              <strong className="tabular-nums">
                                {order.horario_agendado
                                  ? `Agendado ${formatTimeBR(order.horario_agendado)}`
                                  : "Imediato"}
                              </strong>
                            </div>
                          </div>

                          {/* Itens Solicitados */}
                          <div className="rounded-xl border border-stone-200 bg-white p-3">
                            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-500">
                              <UtensilsCrossed className="h-3.5 w-3.5 text-[#C8281E]" />
                              Itens solicitados
                            </p>
                            {items.length === 0 ? (
                              <p className="text-xs text-stone-500">Nenhum item registrado</p>
                            ) : (
                              <ul className="divide-y divide-stone-100 text-sm">
                                {items.map((item) => (
                                  <li
                                    key={item.id}
                                    className="flex flex-wrap items-start justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
                                  >
                                    <div className="space-y-0.5">
                                      <span className="font-bold text-stone-900">
                                        {item.quantidade}x {item.produto_nome}
                                      </span>
                                      {item.observacoes ? (
                                        <div>
                                          <span className="inline-block rounded-md bg-orange-100 px-2 py-0.5 text-xs font-bold text-[#C8281E]">
                                            {item.observacoes}
                                          </span>
                                        </div>
                                      ) : null}
                                      {typeof item.com_acompanhamentos === "boolean" ? (
                                        <div className="text-xs font-bold text-stone-700">
                                          {item.com_acompanhamentos
                                            ? "Com batata e farofa"
                                            : "Sem batata e farofa"}
                                        </div>
                                      ) : null}
                                    </div>
                                    <span className="tabular-nums text-xs font-bold text-stone-700">
                                      {formatBRL(
                                        multiplyDecimalString(
                                          item.preco_unitario,
                                          item.quantidade
                                        )
                                      )}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {/* Endereço e Observações */}
                          {order.endereco_entrega ? (
                            <p className="flex items-start gap-2 rounded-xl bg-amber-50/70 px-3 py-2 text-sm text-stone-800">
                              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
                              <span>
                                <strong className="font-bold">Endereço:</strong>{" "}
                                {order.endereco_entrega}
                              </span>
                            </p>
                          ) : null}

                          {order.observacoes ? (
                            <p className="rounded-xl bg-stone-50 px-3 py-2 text-sm text-stone-700">
                              <strong className="font-semibold">Obs. do pedido:</strong>{" "}
                              {order.observacoes}
                            </p>
                          ) : null}

                          {/* Financeiro */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2 text-xs">
                            <div className="space-x-3 text-stone-600">
                              {isDelivery ? (
                                <span>
                                  Entrega:{" "}
                                  <strong className="tabular-nums text-stone-900">
                                    {formatBRL(order.taxa_entrega)}
                                  </strong>
                                </span>
                              ) : null}
                              <span>
                                Total:{" "}
                                <strong className="tabular-nums text-sm font-extrabold text-stone-900">
                                  {formatBRL(order.valor_total)}
                                </strong>
                              </span>
                            </div>

                            <span
                              className={`tabular-nums font-bold ${
                                info.remainingCents <= 0
                                  ? "text-emerald-700"
                                  : !info.hasPaymentPending
                                    ? "text-sky-800"
                                    : "text-amber-800"
                              }`}
                            >
                              {info.remainingCents <= 0
                                ? `Pago (${formatBRL(order.valor_pago)})`
                                : !info.hasPaymentPending
                                  ? `Cartão na entrega (${formatBRL(info.pendingCardCents)})`
                                  : `Pago ${formatBRL(order.valor_pago)} · Falta ${formatBRL(info.remainingCents)}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Botões de ação focados em Atendimento e Caixa */}
                      <div className="flex flex-wrap items-center gap-2 px-5 pb-5">
                        {info.hasPaymentPending ? (
                          <button
                            type="button"
                            onClick={() => openQuickPayment(order, info.remainingCents)}
                            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-emerald-800 sm:text-sm"
                          >
                            <CreditCard className="h-4 w-4" />
                            Receber {formatBRL(info.remainingCents)}
                          </button>
                        ) : null}
                        {editable ? (
                          <Link
                            to={`/pedidos/${order.id}?editar=1`}
                            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#F5B82E] bg-[#FFF3E6] px-3.5 py-2.5 text-xs font-bold text-[#C8281E] transition hover:bg-orange-100 sm:text-sm"
                          >
                            <Edit3 className="h-4 w-4" />
                            Editar
                          </Link>
                        ) : null}
                        <Link
                          to={`/pedidos/${order.id}`}
                          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold text-stone-800 transition hover:bg-stone-50 sm:text-sm"
                        >
                          Abrir
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* SEÇÃO 2: LISTA / TABELA COMPACTA (Saiu para entrega, Concluídos e Cancelados já sem pendências) */}
          {bottomListOrders.length > 0 ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-stone-900">
                  Concluídos e Cancelados ({bottomListOrders.length})
                </h2>
                <span className="text-xs text-stone-500">
                  Pedidos já entregues/finalizados sem pendência
                </span>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-[#F4DFD1] bg-white shadow-[0_2px_10px_-3px_rgba(154,42,18,0.06)]">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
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
                    {bottomListOrders.map(({ order }) => {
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
                                      <span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 font-bold text-[#C8281E]">
                                        {it.observacoes}
                                      </span>
                                    ) : null}
                                    {typeof it.com_acompanhamentos === "boolean" ? (
                                      <span className="ml-1 rounded bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-700">
                                        {it.com_acompanhamentos
                                          ? "+ Batata + Farofa"
                                          : "sem batata/farofa"}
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
                                Taxa:{" "}
                                <strong className="tabular-nums">
                                  {formatBRL(order.taxa_entrega)}
                                </strong>
                              </p>
                            ) : null}
                            {order.endereco_entrega ? (
                              <p className="mt-0.5 max-w-xs truncate text-xs text-stone-500">
                                {order.endereco_entrega}
                              </p>
                            ) : null}
                          </td>
                          <td className="tabular-nums px-4 py-3.5 text-stone-700">
                            {order.horario_agendado
                              ? formatTimeBR(order.horario_agendado)
                              : "Imediato"}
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
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#F5B82E] bg-[#FFF3E6] px-3 py-1.5 text-xs font-bold text-[#C8281E] hover:bg-orange-100"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  Editar
                                </Link>
                              ) : null}
                              <Link
                                to={`/pedidos/${order.id}`}
                                className="inline-flex min-h-9 items-center rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-800 hover:border-[#C8281E] hover:text-[#C8281E]"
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
            </section>
          ) : null}
        </div>
      )}

      {/* Modal Rápido de Recebimento de Pagamento */}
      <Modal
        open={payOrder !== null}
        onClose={() => setPayOrder(null)}
        title={payOrder ? `Receber Pagamento — Pedido #${payOrder.numero}` : ""}
        subtitle={
          payOrder
            ? `Cliente: ${payOrder.cliente_nome || "Não informado"} · Total: ${formatBRL(payOrder.valor_total)}`
            : undefined
        }
      >
        {payOrder ? (
          <form onSubmit={handleQuickPayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(["pix", "cartao"] as const).map((forma) => (
                <button
                  key={forma}
                  type="button"
                  onClick={() => setPayForma(forma)}
                  className={`min-h-11 rounded-xl border text-sm font-bold ${
                    payForma === forma
                      ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                      : "border-stone-300 bg-white text-stone-700"
                  }`}
                >
                  {getPaymentMethodLabel(forma)}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="quick-pay-val" className="mb-1 block text-xs font-semibold text-stone-700">
                Valor recebido (R$)
              </label>
              <input
                id="quick-pay-val"
                type="text"
                inputMode="decimal"
                required
                value={payValor}
                onChange={(e) => setPayValor(e.target.value)}
                className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 px-3.5 text-sm outline-none focus:border-[#C8281E]"
              />
            </div>

            {payOrder.tipo_entrega === "delivery" && payForma === "cartao" ? (
              <label className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs font-semibold text-stone-800">
                <input
                  type="checkbox"
                  checked={payConfirmado}
                  onChange={(e) => setPayConfirmado(e.target.checked)}
                  className="h-4 w-4 accent-[#C8281E]"
                />
                Já pago agora (desmarque se o motoboy vai cobrar na maquininha na entrega)
              </label>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayOrder(null)}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPayment}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                {savingPayment ? "Confirmando..." : "Confirmar Recebimento"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
