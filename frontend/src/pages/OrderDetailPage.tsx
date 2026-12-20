import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CreditCard,
  Edit3,
  MessageCircle,
  Plus,
  Trash2,
} from "lucide-react";
import { Modal } from "../components/Modal";
import { ErrorBanner } from "../components/States";
import {
  DeliveryBadge,
  getOriginLabel,
  getPaymentMethodLabel,
  OrderStatusBadge,
  PaymentStatusBadge,
  ReservaBadge,
} from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import { hasChickenSides } from "../lib/chickenSides";
import {
  buildChickenObservation,
  getInitialCut,
  getProductCutRule,
  hasCutSelector,
  parseChickenObservation,
  type ChickenCut,
} from "../lib/chickenCut";
import {
  buildTodaySaoPauloISO,
  extractTimeHHMM,
  formatDateTimeBR,
  formatTimeBR,
} from "../lib/datetime";
import { notifyOrdersUpdated } from "../lib/events";
import {
  centsToDecimalString,
  formatBankMoneyInput,
  formatBRL,
  multiplyDecimalString,
  parseUserMoneyInput,
  subtractCents,
} from "../lib/money";
import { buildWhatsAppUrl } from "../lib/whatsapp";
import type {
  Customer,
  DeliveryType,
  OrderDetail,
  OrderItem,
  OrderOrigin,
  PaymentMethod,
  Product,
} from "../types/api";

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Edição de metadados do pedido (rascunho ou confirmado/em andamento)
  const [editOpen, setEditOpen] = useState(false);
  const [editOrigem, setEditOrigem] = useState<OrderOrigin>("presencial");
  const [editEntrega, setEditEntrega] = useState<DeliveryType>("retirada");
  const [editEndereco, setEditEndereco] = useState("");
  const [editTaxa, setEditTaxa] = useState("0,00");
  const [editHorario, setEditHorario] = useState("");
  const [editObs, setEditObs] = useState("");
  const [editClienteId, setEditClienteId] = useState("");
  const [editClienteNome, setEditClienteNome] = useState("");
  const [editClienteTelefone, setEditClienteTelefone] = useState("");

  // Adicionar item
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [newItemProductId, setNewItemProductId] = useState("");
  const [newItemQty, setNewItemQty] = useState("1");
  const [newItemCut, setNewItemCut] = useState<ChickenCut | null>(null);
  const [newItemObs, setNewItemObs] = useState("");
  const [newItemSides, setNewItemSides] = useState(true);

  // Editar observação / corte de um item existente
  const [editingItem, setEditingItem] = useState<OrderItem | null>(null);
  const [editItemCut, setEditItemCut] = useState<ChickenCut | null>(null);
  const [editItemObs, setEditItemObs] = useState("");
  const [editItemSides, setEditItemSides] = useState(true);

  // Cancelamento com confirmação
  const [cancelOpen, setCancelOpen] = useState(false);

  // Pagamento
  const [payForma, setPayForma] = useState<PaymentMethod>("pix");
  const [payValorManual, setPayValorManual] = useState<{
    orderId: string;
    remainingCents: number;
    value: string;
  } | null>(null);
  const [payConfirmado, setPayConfirmado] = useState(true);

  const loadOrder = useCallback(async () => {
    if (!id) {
      return;
    }
    try {
      const [detail, prods, custs] = await Promise.all([
        api.orders.get(id),
        api.products.list(true),
        api.customers.list(200),
      ]);
      setOrder(detail);
      setProducts(prods);
      setCustomers(custs);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erro ao carregar pedido.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const customerName = useMemo(() => {
    if (!order) {
      return null;
    }
    if (order.cliente_nome) {
      return order.cliente_nome;
    }
    if (!order.cliente_id) {
      return null;
    }
    return customers.find((c) => c.id === order.cliente_id)?.nome ?? "Cliente cadastrado";
  }, [order, customers]);

  const remainingCents = useMemo(() => {
    if (!order) {
      return 0;
    }
    return subtractCents(order.valor_total, order.valor_pago);
  }, [order]);

  // Derive the suggestion from the current balance, not from the first load.
  // A partial payment typed by the user applies only to that order and balance.
  const payValor =
    payValorManual && payValorManual.orderId === order?.id &&
    payValorManual.remainingCents === remainingCents
      ? payValorManual.value
      : centsToDecimalString(remainingCents).replace(".", ",");

  useEffect(() => {
    setPayValorManual(null);
  }, [order?.id, remainingCents]);

  const pendingCardCents = useMemo(() => {
    if (!order) {
      return 0;
    }
    return order.pagamentos
      .filter((p) => p.status === "pendente" && p.forma === "cartao")
      .reduce((acc, p) => acc + subtractCents(p.valor, "0.00"), 0);
  }, [order]);

  const canDepartDelivery = useMemo(() => {
    if (!order) {
      return false;
    }
    return remainingCents <= 0 || pendingCardCents >= remainingCents;
  }, [order, remainingCents, pendingCardCents]);

  const canConcludeOrder = useMemo(() => {
    if (!order) {
      return false;
    }
    if (order.tipo_entrega === "delivery") {
      return remainingCents <= 0 || pendingCardCents >= remainingCents;
    }
    return remainingCents <= 0;
  }, [order, remainingCents, pendingCardCents]);

  const openEditOrder = useCallback(() => {
    if (!order) {
      return;
    }
    setEditOrigem(order.origem);
    setEditEntrega(order.tipo_entrega);
    setEditEndereco(order.endereco_entrega ?? "");
    setEditTaxa(order.taxa_entrega.replace(".", ","));
    setEditHorario(extractTimeHHMM(order.horario_agendado));
    setEditObs(order.observacoes ?? "");
    setEditClienteId(order.cliente_id ?? "");
    setEditClienteNome(order.cliente_nome ?? customerName ?? "");
    setEditClienteTelefone(order.cliente_telefone ?? "");
    setEditOpen(true);
  }, [order, customerName]);

  useEffect(() => {
    if (order && searchParams.get("editar") === "1") {
      openEditOrder();
      setSearchParams({}, { replace: true });
    }
  }, [order, searchParams, setSearchParams, openEditOrder]);

  async function saveOrderMeta(event: FormEvent) {
    event.preventDefault();
    if (!order) {
      return;
    }
    if (!editClienteNome.trim()) {
      showToast("Informe o nome do cliente.", "error");
      return;
    }
    if (editEntrega === "delivery" && !editClienteTelefone.trim()) {
      showToast("Telefone do cliente é obrigatório para pedidos delivery.", "error");
      return;
    }
    const taxa = editEntrega === "retirada" ? "0.00" : parseUserMoneyInput(editTaxa);
    if (!taxa) {
      showToast("Informe uma taxa de entrega válida.", "error");
      return;
    }
    if (editEntrega === "delivery" && !editEndereco.trim()) {
      showToast("Informe o endereço de entrega para delivery.", "error");
      return;
    }
    let scheduled: string | null = null;
    if (editHorario.trim()) {
      scheduled = buildTodaySaoPauloISO(editHorario);
      if (!scheduled) {
        showToast("Horário agendado inválido.", "error");
        return;
      }
    }
    setBusyAction("edit-order");
    try {
      const updated = await api.orders.update(order.id, {
        cliente_id: editClienteId || null,
        cliente_nome: editClienteNome.trim(),
        cliente_telefone: editClienteTelefone.trim() || null,
        origem: editOrigem,
        tipo_entrega: editEntrega,
        endereco_entrega: editEntrega === "delivery" ? editEndereco.trim() || null : null,
        taxa_entrega: taxa,
        horario_agendado: scheduled,
        observacoes: editObs.trim() || null,
      });
      setOrder(updated);
      setEditOpen(false);
      showToast("Dados do pedido atualizados.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Falha ao salvar alterações.", "error");
    } finally {
      setBusyAction(null);
    }
  }

  const selectedNewProduct = useMemo(
    () => products.find((p) => p.id === newItemProductId),
    [products, newItemProductId]
  );

  function handleSelectNewProduct(productId: string) {
    setNewItemProductId(productId);
    const prod = products.find((p) => p.id === productId);
    setNewItemCut(prod ? getInitialCut(prod) : null);
    setNewItemSides(true);
  }

  async function handleAddItem(event: FormEvent) {
    event.preventDefault();
    if (!order || !newItemProductId) {
      return;
    }
    const qty = Number.parseInt(newItemQty, 10);
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast("Quantidade deve ser maior que zero.", "error");
      return;
    }
    const rule = selectedNewProduct ? getProductCutRule(selectedNewProduct) : "none";
    if (rule === "mandatory" && !newItemCut) {
      showToast("Selecione obrigatoriamente se o frango é Inteiro ou Cortado.", "error");
      return;
    }
    const obs = buildChickenObservation(rule !== "none", newItemCut, newItemObs);

    setBusyAction("add-item");
    try {
      await api.orders.addItem(order.id, {
        produto_id: newItemProductId,
        quantidade: qty,
        observacoes: obs,
        ...(hasChickenSides(newItemProductId) ? { com_acompanhamentos: newItemSides } : {}),
      });
      setAddItemOpen(false);
      setNewItemQty("1");
      setNewItemCut(null);
      setNewItemObs("");
      await loadOrder();
      showToast("Item adicionado ao pedido.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Erro ao adicionar item.", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleChangeItemQty(itemId: string, newQty: number) {
    if (!order || newQty <= 0) {
      return;
    }
    setBusyAction(`item-${itemId}`);
    try {
      await api.orders.updateItem(order.id, itemId, { quantidade: newQty });
      await loadOrder();
      showToast("Quantidade atualizada.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Erro ao alterar quantidade.", "error");
    } finally {
      setBusyAction(null);
    }
  }

  function resolveItemProductInfo(item: OrderItem) {
    const prod = products.find((p) => p.id === item.produto_id);
    return prod ?? { nome: item.produto_nome, tipo_estoque: null };
  }

  function openEditItemModal(item: OrderItem) {
    const info = resolveItemProductInfo(item);
    const parsed = parseChickenObservation(item.observacoes);
    setEditingItem(item);
    setEditItemCut(parsed.cut ?? getInitialCut(info));
    setEditItemObs(parsed.extraNote);
    setEditItemSides(item.com_acompanhamentos ?? true);
  }

  async function handleSaveItemObs(event: FormEvent) {
    event.preventDefault();
    if (!order || !editingItem) {
      return;
    }
    const info = resolveItemProductInfo(editingItem);
    const rule = getProductCutRule(info);
    if (rule === "mandatory" && !editItemCut) {
      showToast("Selecione obrigatoriamente se o frango é Inteiro ou Cortado.", "error");
      return;
    }
    const nextObs = buildChickenObservation(
      rule !== "none",
      editItemCut,
      editItemObs
    );

    setBusyAction(`obs-${editingItem.id}`);
    try {
      await api.orders.updateItem(order.id, editingItem.id, {
        observacoes: nextObs,
        ...(hasChickenSides(editingItem.produto_id) ? { com_acompanhamentos: editItemSides } : {}),
      });
      setEditingItem(null);
      await loadOrder();
      showToast("Observação do item atualizada.", "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Erro ao atualizar item.",
        "error"
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteItem(itemId: string) {
    if (!order) {
      return;
    }
    setBusyAction(`del-${itemId}`);
    try {
      await api.orders.deleteItem(order.id, itemId);
      await loadOrder();
      showToast("Item removido.", "info");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Erro ao remover item.", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function runTransition(
    key: string,
    fn: (orderId: string) => Promise<OrderDetail>,
    successMsg: string
  ) {
    if (!order || busyAction) {
      return;
    }
    setBusyAction(key);
    try {
      const updated = await fn(order.id);
      setOrder(updated);
      notifyOrdersUpdated();
      if (updated.aviso_pagamento) {
        showToast(updated.aviso_pagamento, "warning");
      } else {
        showToast(successMsg, "success");
      }
      setCancelOpen(false);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Operação não concluída.", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreatePayment(event: FormEvent) {
    event.preventDefault();
    if (!order || busyAction) {
      return;
    }
    const decimal = parseUserMoneyInput(payValor);
    if (!decimal || decimal === "0.00") {
      showToast("Informe um valor maior que zero (ex.: 45,00).", "error");
      return;
    }
    setBusyAction("add-payment");
    try {
      await api.payments.create(order.id, {
        forma: payForma,
        valor: decimal,
        confirmado: payConfirmado,
      });
      setPayValorManual(null);
      notifyOrdersUpdated();
      await loadOrder();
      showToast("Pagamento registrado.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Erro ao registrar pagamento.", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePaymentStatus(
    paymentId: string,
    status: "confirmado" | "cancelado" | "estornado"
  ) {
    setBusyAction(`pay-${paymentId}`);
    try {
      await api.payments.update(paymentId, { status });
      notifyOrdersUpdated();
      await loadOrder();
      showToast("Status do pagamento atualizado.", "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Falha ao atualizar pagamento.", "error");
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl border border-stone-200 bg-white" />;
  }

  if (error || !order) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate("/pedidos")}
          className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-stone-700"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar para pedidos
        </button>
        <ErrorBanner message={error ?? "Pedido não encontrado."} onRetry={() => void loadOrder()} />
      </div>
    );
  }

  const isDraft = order.status === "rascunho";
  const isEditable = order.status !== "concluido" && order.status !== "cancelado";
  const canCancel = order.status === "rascunho" || order.status === "confirmado";
  const canPay = order.status !== "rascunho" && order.status !== "cancelado";

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate("/pedidos")}
            aria-label="Voltar para pedidos"
            className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="tabular-nums text-2xl font-extrabold text-stone-900">
                Pedido #{order.numero}
              </h1>
              <OrderStatusBadge status={order.status} />
              <DeliveryBadge type={order.tipo_entrega} />
            </div>
            <p className="mt-1 text-sm text-stone-600">
              Origem: <strong>{getOriginLabel(order.origem)}</strong>
              {customerName ? (
                <>
                  {" "}
                  · Cliente: <strong>{customerName}</strong>
                  {order.cliente_telefone ? (
                    <>
                      {" "}
                      ({order.cliente_telefone})
                      {buildWhatsAppUrl(order.cliente_telefone) ? (
                        <a
                          href={buildWhatsAppUrl(order.cliente_telefone) ?? "#"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900 hover:bg-emerald-200"
                        >
                          <MessageCircle className="h-3 w-3" />
                          WhatsApp
                        </a>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : (
                " · Sem cliente vinculado"
              )}
              {order.horario_agendado ? (
                <>
                  {" "}
                  · Agendado para{" "}
                  <strong className="tabular-nums text-amber-900">
                    {formatTimeBR(order.horario_agendado)}
                  </strong>
                </>
              ) : (
                " · Pedido imediato"
              )}
            </p>
          </div>
        </div>

        {/* Barra de ações do pedido */}
        <div className="flex flex-wrap gap-2">
          {isEditable ? (
            <button
              type="button"
              onClick={openEditOrder}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 hover:bg-stone-50"
            >
              <Edit3 className="h-4 w-4" />
              Editar dados do pedido
            </button>
          ) : null}

          {isDraft ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runTransition(
                  "confirm",
                  api.orders.confirm,
                  "Pedido confirmado e estoque reservado."
                )
              }
              className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white shadow-xs hover:brightness-105 disabled:opacity-60"
            >
              {busyAction === "confirm" ? "Confirmando..." : "Confirmar Pedido"}
            </button>
          ) : null}

          {order.status === "confirmado" ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runTransition(
                  "prepare",
                  api.orders.prepare,
                  "Preparação iniciada e pedido marcado como pronto!"
                )
              }
              className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white shadow-xs hover:brightness-105 disabled:opacity-60"
            >
              {busyAction === "prepare" ? "Preparando..." : "Iniciar Preparação (Marcar Pronto)"}
            </button>
          ) : null}

          {order.status === "em_preparacao" ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runTransition("ready", api.orders.ready, "Pedido marcado como pronto.")
              }
              className="min-h-11 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              Marcar Pronto
            </button>
          ) : null}

          {order.status === "pronto" && order.tipo_entrega === "delivery" ? (
            <button
              type="button"
              disabled={busyAction !== null || !canDepartDelivery}
              title={
                !canDepartDelivery
                  ? "Registre o pagamento (ou lance Cartão pendente para maquininha na entrega) antes de sair"
                  : undefined
              }
              onClick={() =>
                void runTransition(
                  "depart",
                  api.orders.depart,
                  "Pedido saiu para entrega e foi marcado como concluído!"
                )
              }
              className="min-h-11 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {canDepartDelivery
                ? "Saiu para Entrega (Concluir)"
                : "Saiu p/ Entrega (Falta Pagamento)"}
            </button>
          ) : null}

          {(order.status === "pronto" && order.tipo_entrega === "retirada") ||
          (order.status === "saiu_para_entrega" && order.tipo_entrega === "delivery") ? (
            <button
              type="button"
              disabled={busyAction !== null || !canConcludeOrder}
              title={
                !canConcludeOrder
                  ? "Registre e confirme o pagamento antes de entregar/concluir o pedido"
                  : undefined
              }
              onClick={() =>
                void runTransition("conclude", api.orders.conclude, "Pedido entregue e concluído!")
              }
              className="min-h-11 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {canConcludeOrder ? "Entregar Pedido (Concluir)" : "Entregar (Falta Pagamento)"}
            </button>
          ) : null}

          {canCancel ? (
            <button
              type="button"
              onClick={() => setCancelOpen(true)}
              className="min-h-11 rounded-xl border border-rose-300 bg-rose-50 px-4 text-sm font-bold text-rose-800 hover:bg-rose-100"
            >
              Cancelar Pedido
            </button>
          ) : null}
        </div>
      </div>

      {order.aviso_pagamento ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <p className="text-sm font-semibold">{order.aviso_pagamento}</p>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Itens e Endereço */}
        <div className="space-y-6 lg:col-span-7">
          {order.endereco_entrega || order.observacoes ? (
            <section className="space-y-2 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              {order.endereco_entrega ? (
                <p className="text-sm text-stone-800">
                  <strong className="font-bold">Endereço:</strong> {order.endereco_entrega}
                </p>
              ) : null}
              {order.observacoes ? (
                <p className="text-sm text-stone-700">
                  <strong className="font-bold">Observações:</strong> {order.observacoes}
                </p>
              ) : null}
            </section>
          ) : null}

          <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-stone-900">Itens do Pedido</h2>
                {isEditable ? (
                  <p className="text-xs text-stone-500">
                    Você pode adicionar itens, ajustar quantidades ou trocar Inteiro/Cortado.
                  </p>
                ) : null}
              </div>
              {isEditable ? (
                <button
                  type="button"
                  onClick={() => {
                    const first = products[0];
                    setNewItemProductId(first?.id ?? "");
                    setNewItemCut(first ? getInitialCut(first) : null);
                    setNewItemObs("");
                    setAddItemOpen(true);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#FFF3E6] px-3.5 text-xs font-bold text-[#C8281E] hover:bg-orange-100"
                >
                  <Plus className="h-4 w-4" />
                  Adicionar item
                </button>
              ) : null}
            </div>

            {order.itens.length === 0 ? (
              <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-500">
                Nenhum item adicionado ainda neste pedido.
              </p>
            ) : (
              <div className="divide-y divide-stone-100">
                {order.itens.map((item) => {
                  const itemHasCut = hasCutSelector(resolveItemProductInfo(item));
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-stone-900">{item.produto_nome}</p>
                          <ReservaBadge status={item.reserva_status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                          <span className="tabular-nums">
                            Unitário: {formatBRL(item.preco_unitario)}
                          </span>
                          {item.observacoes ? (
                            <span className="rounded-md bg-orange-100 px-2 py-0.5 font-bold text-[#C8281E]">
                              {item.observacoes}
                            </span>
                          ) : null}
                          {hasChickenSides(item.produto_id) && typeof item.com_acompanhamentos === "boolean" ? (
                            <span className="rounded-md bg-stone-100 px-2 py-0.5 font-bold text-stone-700">
                              {item.com_acompanhamentos ? "Com batata e farofa" : "Sem batata e farofa"}
                            </span>
                          ) : null}
                          {isEditable ? (
                            <button
                              type="button"
                              onClick={() => openEditItemModal(item)}
                              className="inline-flex items-center gap-1 font-bold text-[#C8281E] hover:underline"
                            >
                              <Edit3 className="h-3 w-3" />
                              {itemHasCut
                                ? item.observacoes
                                  ? "Alterar corte/obs."
                                  : "Definir Inteiro/Cortado"
                                : item.observacoes
                                  ? "Editar observação"
                                  : "Adicionar observação"}
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        {isEditable ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={item.quantidade <= 1 || busyAction !== null}
                              onClick={() => void handleChangeItemQty(item.id, item.quantidade - 1)}
                              className="h-9 w-9 rounded-lg border border-stone-300 text-sm font-bold disabled:opacity-40"
                            >
                              -
                            </button>
                            <span className="tabular-nums w-6 text-center text-sm font-bold">
                              {item.quantidade}
                            </span>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleChangeItemQty(item.id, item.quantidade + 1)}
                              className="h-9 w-9 rounded-lg border border-stone-300 text-sm font-bold"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleDeleteItem(item.id)}
                              aria-label={`Remover ${item.produto_nome}`}
                              className="ml-1 flex h-9 w-9 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <span className="tabular-nums rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-800">
                            {item.quantidade}x
                          </span>
                        )}

                        <span className="tabular-nums w-24 text-right font-bold text-stone-900">
                          {formatBRL(multiplyDecimalString(item.preco_unitario, item.quantidade))}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-1.5 border-t border-stone-200 pt-3 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Taxa de entrega</span>
                <span className="tabular-nums font-semibold">
                  {formatBRL(order.taxa_entrega)}
                </span>
              </div>
              <div className="flex justify-between text-base font-extrabold text-stone-900">
                <span>{isDraft ? "Total estimado" : "Valor total"}</span>
                <span className="tabular-nums text-[#C8281E]">
                  {formatBRL(isDraft ? order.valor_estimado : order.valor_total)}
                </span>
              </div>
            </div>
          </section>

          {/* Linha do tempo */}
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 text-base font-bold text-stone-900">Registros de Horário</h2>
            <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-stone-500">Criado</dt>
                <dd className="tabular-nums font-semibold text-stone-900">
                  {formatDateTimeBR(order.criado_em)}
                </dd>
              </div>
              <div>
                <dt className="text-stone-500">Confirmado</dt>
                <dd className="tabular-nums font-semibold text-stone-900">
                  {formatDateTimeBR(order.confirmado_em)}
                </dd>
              </div>
              <div>
                <dt className="text-stone-500">Preparação</dt>
                <dd className="tabular-nums font-semibold text-stone-900">
                  {formatDateTimeBR(order.inicio_preparacao_em)}
                </dd>
              </div>
              <div>
                <dt className="text-stone-500">Cancelado</dt>
                <dd className="tabular-nums font-semibold text-stone-900">
                  {formatDateTimeBR(order.cancelado_em)}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        {/* Pagamentos */}
        <div className="space-y-5 lg:col-span-5">
          <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-[#C8281E]" />
              <h2 className="text-base font-bold text-stone-900">
                Pagamentos ({order.tipo_entrega === "retirada" ? "Pix / Cartão / Dinheiro" : "Pix / Cartão"})
              </h2>
            </div>

            {isDraft ? (
              <p className="rounded-xl bg-stone-50 p-3 text-sm text-stone-600">
                Confirme o pedido primeiro para registrar pagamentos manuais.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-3 text-center">
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-stone-500">Total</p>
                    <p className="tabular-nums text-sm font-extrabold text-stone-900">
                      {formatBRL(order.valor_total)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-stone-500">Pago</p>
                    <p className="tabular-nums text-sm font-extrabold text-emerald-700">
                      {formatBRL(order.valor_pago)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-stone-500">Restante</p>
                    <p className="tabular-nums text-sm font-extrabold text-[#C8281E]">
                      {formatBRL(Math.max(0, remainingCents))}
                    </p>
                  </div>
                </div>

                {canPay && remainingCents > 0 ? (
                  <form
                    onSubmit={handleCreatePayment}
                    className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5"
                  >
                    <p className="text-xs font-bold uppercase tracking-wider text-stone-600">
                      Registrar Pagamento
                    </p>
                    <div
                      className={`grid gap-2 ${
                        order.tipo_entrega === "retirada" ? "grid-cols-3" : "grid-cols-2"
                      }`}
                    >
                      {(order.tipo_entrega === "retirada"
                        ? (["pix", "cartao", "dinheiro"] as const)
                        : (["pix", "cartao"] as const)
                      ).map((forma) => (
                        <button
                          key={forma}
                          type="button"
                          onClick={() => setPayForma(forma)}
                          className={`min-h-10 rounded-xl border text-sm font-bold ${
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
                      <label htmlFor="pay-valor" className="mb-1 block text-xs font-semibold text-stone-700">
                        Valor (R$)
                      </label>
                      <input
                        id="pay-valor"
                        type="text"
                        inputMode="numeric"
                        value={payValor}
                        onChange={(e) => setPayValorManual({
                          orderId: order.id,
                          remainingCents,
                          value: formatBankMoneyInput(e.target.value),
                        })}
                        placeholder="0,00"
                        className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm outline-none focus:border-[#C8281E]"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-sm font-medium text-stone-800">
                      <input
                        type="checkbox"
                        checked={payConfirmado}
                        onChange={(e) => setPayConfirmado(e.target.checked)}
                        className="h-4 w-4 accent-[#C8281E]"
                      />
                      {order.tipo_entrega === "delivery" && payForma === "cartao"
                        ? "Já pago agora (desmarque para cobrar na maquininha na entrega)"
                        : "Pagamento já recebido/confirmado agora"}
                    </label>

                    <button
                      type="submit"
                      disabled={busyAction !== null}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 text-sm font-bold text-white hover:brightness-105 disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" />
                      {busyAction === "add-payment" ? "Registrando..." : "Registrar pagamento"}
                    </button>
                  </form>
                ) : null}

                {order.pagamentos.length === 0 ? (
                  <p className="text-sm text-stone-500">Nenhum pagamento lançado ainda.</p>
                ) : (
                  <div className="space-y-2.5">
                    {order.pagamentos.map((pg) => (
                      <div
                        key={pg.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 p-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-stone-900">
                              {getPaymentMethodLabel(pg.forma)}
                            </span>
                            <PaymentStatusBadge status={pg.status} />
                          </div>
                          <p className="tabular-nums text-xs text-stone-500">
                            {formatBRL(pg.valor)} ·{" "}
                            {pg.pago_em
                              ? `Pago em ${formatDateTimeBR(pg.pago_em)}`
                              : `Lançado em ${formatDateTimeBR(pg.criado_em)}`}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {pg.status === "pendente" ? (
                            <>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => void handlePaymentStatus(pg.id, "confirmado")}
                                className="min-h-9 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => void handlePaymentStatus(pg.id, "cancelado")}
                                className="min-h-9 rounded-lg border border-stone-300 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                              >
                                Cancelar
                              </button>
                            </>
                          ) : null}
                          {pg.status === "confirmado" ? (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handlePaymentStatus(pg.id, "estornado")}
                              className="min-h-9 rounded-lg border border-rose-300 px-3 text-xs font-bold text-rose-800 hover:bg-rose-50"
                            >
                              Marcar Estornado
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      {/* Modal editar dados do pedido */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Editar Pedido #${order.numero}`}
      >
        <form onSubmit={saveOrderMeta} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">Origem</label>
              <select
                value={editOrigem === "telefone" ? "whatsapp" : editOrigem}
                onChange={(e) => setEditOrigem(e.target.value as OrderOrigin)}
                className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="presencial">Balcão</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">Entrega</label>
              <select
                value={editEntrega}
                onChange={(e) => {
                  const val = e.target.value as DeliveryType;
                  setEditEntrega(val);
                  if (val === "retirada") {
                    setEditTaxa("0,00");
                  }
                }}
                className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="retirada">Retirada</option>
                <option value="delivery">Delivery</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Trocar para cliente cadastrado (opcional)
              </label>
              <select
                value={editClienteId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setEditClienteId(nextId);
                  const found = customers.find((c) => c.id === nextId);
                  if (found) {
                    setEditClienteNome(found.nome);
                    setEditClienteTelefone(found.telefone ?? "");
                  }
                }}
                className="min-h-10 w-full rounded-xl border border-stone-300 bg-white px-3 text-xs"
              >
                <option value="">Manter / cadastrar com os dados abaixo</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                    {c.telefone ? ` (${c.telefone})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Nome do cliente *
                </label>
                <input
                  type="text"
                  required
                  value={editClienteNome}
                  onChange={(e) => setEditClienteNome(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Telefone {editEntrega === "delivery" ? "*" : "(opcional)"}
                </label>
                <input
                  type="tel"
                  required={editEntrega === "delivery"}
                  value={editClienteTelefone}
                  onChange={(e) => setEditClienteTelefone(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                />
              </div>
            </div>
          </div>

          {editEntrega === "delivery" ? (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-stone-700">Endereço</label>
                <input
                  type="text"
                  value={editEndereco}
                  onChange={(e) => setEditEndereco(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">Taxa (R$)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={editTaxa}
                  onChange={(e) => setEditTaxa(formatBankMoneyInput(e.target.value))}
                  className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
                />
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Horário hoje
              </label>
              <input
                type="time"
                value={editHorario}
                onChange={(e) => setEditHorario(e.target.value)}
                className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">Observações</label>
              <input
                type="text"
                value={editObs}
                onChange={(e) => setEditObs(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busyAction === "edit-order"}
              className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white"
            >
              {busyAction === "edit-order" ? "Salvando..." : "Salvar alterações"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal adicionar item */}
      <Modal
        open={addItemOpen}
        onClose={() => setAddItemOpen(false)}
        title="Adicionar Item ao Pedido"
      >
        <form onSubmit={handleAddItem} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">Produto</label>
            <select
              value={newItemProductId}
              onChange={(e) => handleSelectNewProduct(e.target.value)}
              required
              className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome} — {formatBRL(p.preco)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">Quantidade</label>
            <input
              type="number"
              min={1}
              required
              value={newItemQty}
              onChange={(e) => setNewItemQty(e.target.value)}
              className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>

          {selectedNewProduct && hasCutSelector(selectedNewProduct) ? (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                {getProductCutRule(selectedNewProduct) === "mandatory"
                  ? "Corte do frango (obrigatório) *"
                  : "Preparo da linguiça (padrão inteira)"}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["Inteiro", "Cortado"] as const).map((cutOption) => (
                  <button
                    key={cutOption}
                    type="button"
                    onClick={() => setNewItemCut(cutOption)}
                    className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                      newItemCut === cutOption
                        ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                        : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    {cutOption}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {hasChickenSides(newItemProductId) ? (
            <label className="flex items-center gap-2 text-sm font-semibold text-stone-800">
              <input type="checkbox" checked={newItemSides} onChange={(e) => setNewItemSides(e.target.checked)} className="h-5 w-5 accent-[#C8281E]" />
              + Batata + Farofa
            </label>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              Observação adicional (opcional)
            </label>
            <input
              type="text"
              value={newItemObs}
              onChange={(e) => setNewItemObs(e.target.value)}
              placeholder="Ex.: bem passado, sem farofa..."
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddItemOpen(false)}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={busyAction === "add-item"}
              className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white"
            >
              {busyAction === "add-item" ? "Adicionando..." : "Adicionar"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal editar corte / observação de item existente */}
      <Modal
        open={editingItem !== null}
        onClose={() => setEditingItem(null)}
        title={editingItem ? `Editar Item: ${editingItem.produto_nome}` : ""}
      >
        {editingItem ? (
          <form onSubmit={handleSaveItemObs} className="space-y-4">
            {(() => {
              const info = resolveItemProductInfo(editingItem);
              const rule = getProductCutRule(info);
              return rule !== "none" ? (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-stone-700">
                    {rule === "mandatory"
                      ? "Corte do frango (obrigatório) *"
                      : "Preparo da linguiça (padrão inteira)"}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(["Inteiro", "Cortado"] as const).map((cutOption) => (
                      <button
                        key={cutOption}
                        type="button"
                        onClick={() => setEditItemCut(cutOption)}
                        className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                          editItemCut === cutOption
                            ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                            : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                        }`}
                      >
                        {cutOption}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null;
            })()}

            {hasChickenSides(editingItem.produto_id) ? (
              <label className="flex items-center gap-2 text-sm font-semibold text-stone-800">
                <input type="checkbox" checked={editItemSides} onChange={(e) => setEditItemSides(e.target.checked)} className="h-5 w-5 accent-[#C8281E]" />
                + Batata + Farofa
              </label>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Observação adicional (opcional)
              </label>
              <input
                type="text"
                value={editItemObs}
                onChange={(e) => setEditItemObs(e.target.value)}
                placeholder="Ex.: bem passado, sem farofa..."
                className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white"
              >
                Salvar item
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal confirmar cancelamento */}
      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancelar Pedido #${order.numero}?`}
        subtitle="Esta ação libera eventuais reservas ativas no estoque, mas não estorna pagamentos já confirmados."
      >
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setCancelOpen(false)}
            className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700"
          >
            Voltar
          </button>
          <button
            type="button"
            disabled={busyAction === "cancel"}
            onClick={() =>
              void runTransition("cancel", api.orders.cancel, "Pedido cancelado.")
            }
            className="min-h-11 rounded-xl bg-rose-700 px-5 text-sm font-bold text-white hover:bg-rose-800"
          >
            {busyAction === "cancel" ? "Cancelando..." : "Confirmar cancelamento"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
