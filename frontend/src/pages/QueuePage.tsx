import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Bike,
  Check,
  Clock,
  Copy,
  CreditCard,
  Edit3,
  Flame,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Store,
  User,
  UtensilsCrossed,
} from "lucide-react";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorBanner } from "../components/States";
import {
  getOriginLabel,
  getPaymentMethodLabel,
  OrderStatusBadge,
} from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import { parseChickenObservation } from "../lib/chickenCut";
import { hasChickenSides } from "../lib/chickenSides";
import { formatTimeBR, minutesUntil } from "../lib/datetime";
import { notifyOrdersUpdated, onOrdersUpdated } from "../lib/events";
import {
  centsToDecimalString,
  formatBankMoneyInput,
  formatBRL,
  multiplyDecimalString,
  parseUserMoneyInput,
  subtractCents,
} from "../lib/money";
import { buildJumaDeliveryCopy, buildWhatsAppUrl } from "../lib/whatsapp";
import type { DeliveryType, PaymentMethod, QueueEntry } from "../types/api";

function getNextAction(entry: QueueEntry): {
  label: string;
  action: (id: string) => Promise<unknown>;
} | null {
  switch (entry.status) {
    case "confirmado":
      return { label: "Iniciar Preparação (Marcar Pronto)", action: api.orders.prepare };
    case "em_preparacao":
      return { label: "Marcar Pronto", action: api.orders.ready };
    case "pronto":
      return entry.tipo_entrega === "delivery"
        ? { label: "Saiu para Entrega (Concluir)", action: api.orders.depart }
        : { label: "Entregar Pedido (Concluir)", action: api.orders.conclude };
    case "saiu_para_entrega":
      return { label: "Concluir Entrega", action: api.orders.conclude };
    default:
      return null;
  }
}

export function QueuePage() {
  const { showToast } = useToast();
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [deliveryFilter, setDeliveryFilter] = useState<"all" | DeliveryType>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modal rápido de pagamento direto na Fila
  const [payEntry, setPayEntry] = useState<QueueEntry | null>(null);
  const [payForma, setPayForma] = useState<PaymentMethod>("pix");
  const [payValor, setPayValor] = useState("");
  const [payConfirmado, setPayConfirmado] = useState(true);
  const [savingPayment, setSavingPayment] = useState(false);

  const loadQueue = useCallback(async (manual = false) => {
    if (manual) {
      setRefreshing(true);
    }
    try {
      const data = await api.queue();
      setEntries(data);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Não foi possível carregar a fila."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue(false);
    const timer = window.setInterval(() => {
      void loadQueue(false);
    }, 20000);
    const unsubscribe = onOrdersUpdated(() => {
      void loadQueue(false);
    });
    return () => {
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [loadQueue]);

  const chickenSummary = useMemo(() => {
    let total = 0;
    let cortados = 0;
    let inteiros = 0;
    for (const entry of entries) {
      for (const item of entry.itens ?? []) {
        const isChicken =
          hasChickenSides(item.produto_id) ||
          item.produto_nome.toLowerCase().includes("frango");
        if (!isChicken) {
          continue;
        }
        total += item.quantidade;
        const parsed = parseChickenObservation(item.observacoes);
        if (parsed.cut === "Cortado") {
          cortados += item.quantidade;
        } else if (parsed.cut === "Inteiro") {
          inteiros += item.quantidade;
        }
      }
    }
    return { total, cortados, inteiros };
  }, [entries]);

  const counts = useMemo(() => {
    let delivery = 0;
    let retirada = 0;
    for (const e of entries) {
      if (e.tipo_entrega === "delivery") {
        delivery++;
      } else {
        retirada++;
      }
    }
    return { total: entries.length, delivery, retirada };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    if (deliveryFilter === "all") {
      return entries;
    }
    return entries.filter((e) => e.tipo_entrega === deliveryFilter);
  }, [entries, deliveryFilter]);

  async function handleAdvance(entry: QueueEntry) {
    const next = getNextAction(entry);
    if (!next || busyId) {
      return;
    }
    setBusyId(entry.id);
    try {
      await next.action(entry.id);
      showToast(`Pedido #${entry.numero} atualizado.`, "success");
      notifyOrdersUpdated();
      await loadQueue(false);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Falha ao atualizar o pedido.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  }

  function openQuickPayment(entry: QueueEntry, remainingCents: number) {
    setPayEntry(entry);
    setPayForma("pix");
    setPayConfirmado(true);
    setPayValor(centsToDecimalString(remainingCents).replace(".", ","));
  }

  async function handleQuickPayment(event: FormEvent) {
    event.preventDefault();
    if (!payEntry) {
      return;
    }
    const decimal = parseUserMoneyInput(payValor);
    if (!decimal || decimal === "0.00") {
      showToast("Informe um valor válido maior que zero.", "error");
      return;
    }
    setSavingPayment(true);
    try {
      await api.payments.create(payEntry.id, {
        forma: payForma,
        valor: decimal,
        confirmado: payConfirmado,
      });
      setPayEntry(null);
      notifyOrdersUpdated();
      showToast(
        payConfirmado
          ? `Pagamento do pedido #${payEntry.numero} confirmado!`
          : `Cartão na entrega registrado para o pedido #${payEntry.numero}!`,
        "success"
      );
      await loadQueue(false);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Erro ao registrar pagamento.",
        "error"
      );
    } finally {
      setSavingPayment(false);
    }
  }

  async function handleCopyJuma(entry: QueueEntry) {
    const text = buildJumaDeliveryCopy(entry);
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Dados do pedido #${entry.numero} copiados para a Juma!`, "success");
    } catch {
      showToast("Não foi possível copiar automaticamente.", "error");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            Fila de Preparação
          </h1>
          <p className="text-sm text-stone-600">
            Visão completa do pedido: cliente, itens, corte, entrega e valores.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadQueue(true)}
          disabled={refreshing}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          Atualizar fila
        </button>
      </div>

      {/* Resumo consolidado de frangos na fila */}
      {!loading && chickenSummary.total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#F5B82E]/70 bg-gradient-to-r from-[#FFF8E6] to-[#FFF3E6] px-4 py-3 text-sm">
          <div className="flex items-center gap-2 font-extrabold text-[#23120B]">
            <Flame className="h-4 w-4 text-[#EA580C]" />
            <span>
              Frangos na fila agora:{" "}
              <strong className="tabular-nums text-[#C8281E]">{chickenSummary.total}</strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="rounded-lg bg-white px-2.5 py-1 text-stone-800 shadow-2xs">
              Cortados: <strong className="tabular-nums text-[#C8281E]">{chickenSummary.cortados}</strong>
            </span>
            <span className="rounded-lg bg-white px-2.5 py-1 text-stone-800 shadow-2xs">
              Inteiros: <strong className="tabular-nums text-stone-900">{chickenSummary.inteiros}</strong>
            </span>
          </div>
        </div>
      ) : null}

      {/* Filtro rápido Delivery vs Retirada */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setDeliveryFilter("all")}
          className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-1.5 text-sm font-bold transition ${
            deliveryFilter === "all"
              ? "border-[#C8281E] bg-gradient-to-r from-[#C8281E] to-[#EA580C] text-white"
              : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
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

      {error ? <ErrorBanner message={error} onRetry={() => void loadQueue(true)} /> : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((skeleton) => (
            <div
              key={skeleton}
              className="h-56 animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      ) : filteredEntries.length === 0 ? (
        <EmptyState
          title="Nenhum pedido na fila com este filtro"
          description="Todos os pedidos ativos já foram concluídos ou ainda não há pedidos confirmados."
          icon={<Flame className="h-9 w-9" />}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredEntries.map((entry) => {
            const next = getNextAction(entry);
            const minsToPrep = minutesUntil(entry.horario_previsto_preparacao);
            const lockedBySchedule =
              entry.status === "confirmado" &&
              entry.tipo_entrega === "delivery" &&
              minsToPrep !== null &&
              minsToPrep > 0;
            const items = entry.itens ?? [];
            const totalStr = entry.valor_total ?? "0.00";
            const paidStr = entry.valor_pago ?? "0.00";
            const pendingCardStr = entry.valor_cartao_pendente ?? "0.00";
            const feeStr = entry.taxa_entrega ?? "0.00";
            const remainingCents = subtractCents(totalStr, paidStr);
            const pendingCardCents = subtractCents(pendingCardStr, "0.00");
            const isDelivery = entry.tipo_entrega === "delivery";
            const hasAllowedCardOnDelivery =
              isDelivery && pendingCardCents > 0 && pendingCardCents >= remainingCents;
            const lockedByPayment =
              (entry.status === "pronto" || entry.status === "saiu_para_entrega") &&
              remainingCents > 0 &&
              !hasAllowedCardOnDelivery;

            return (
              <article
                key={entry.id}
                className={`flex flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-[#F4DFD1] bg-white shadow-[0_2px_10px_-3px_rgba(154,42,18,0.06)] ${
                  isDelivery
                    ? "border-l-4 border-l-amber-500"
                    : "border-l-4 border-l-emerald-600"
                }`}
              >
                <div>
                  {/* Faixa visual clara: DELIVERY vs RETIRADA */}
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
                    {entry.origem ? (
                      <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-bold text-stone-800">
                        {getOriginLabel(entry.origem)}
                      </span>
                    ) : null}
                  </div>

                  <div className="space-y-3.5 p-5 pb-0">
                    {/* Topo do Card: Número, Status e Links */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-nums text-xl font-extrabold text-stone-900">
                          #{entry.numero}
                        </span>
                        <OrderStatusBadge status={entry.status} />
                      </div>
                      <div className="flex items-center gap-3">
                        <Link
                          to={`/pedidos/${entry.id}?editar=1`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-stone-700 hover:text-[#C8281E]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Editar
                        </Link>
                        <Link
                          to={`/pedidos/${entry.id}`}
                          className="text-sm font-semibold text-[#C8281E] hover:underline"
                        >
                          Ver detalhes
                        </Link>
                      </div>
                    </div>

                    {/* Cliente */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-3.5 py-2.5 text-sm">
                      <div className="flex items-center gap-2 font-bold text-stone-900">
                        <User className="h-4 w-4 text-[#C8281E]" />
                        <span>{entry.cliente_nome || "Cliente não informado"}</span>
                      </div>
                      {entry.cliente_telefone ? (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600">
                            <Phone className="h-3.5 w-3.5" />
                            {entry.cliente_telefone}
                          </span>
                          {buildWhatsAppUrl(entry.cliente_telefone) ? (
                            <a
                              href={buildWhatsAppUrl(entry.cliente_telefone) ?? "#"}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir conversa no WhatsApp"
                              className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900 transition hover:bg-emerald-200"
                            >
                              <MessageCircle className="h-3 w-3" />
                              WhatsApp
                            </a>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {/* Horários */}
                    <div className="flex flex-wrap gap-2.5 text-sm">
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-stone-100 px-2.5 py-1 text-stone-800">
                        <Clock className="h-4 w-4 text-stone-500" />
                        <span className="font-medium">Preparo:</span>
                        <strong className="tabular-nums">
                          {entry.horario_previsto_preparacao
                            ? formatTimeBR(entry.horario_previsto_preparacao)
                            : "Imediato"}
                        </strong>
                      </div>

                      {entry.horario_agendado ? (
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-950">
                          <span className="font-medium">Agendado:</span>
                          <strong className="tabular-nums">
                            {formatTimeBR(entry.horario_agendado)}
                          </strong>
                        </div>
                      ) : null}
                    </div>

                    {/* Itens solicitados */}
                    <div className="rounded-xl border border-stone-200 bg-white p-3">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-500">
                        <UtensilsCrossed className="h-3.5 w-3.5 text-[#C8281E]" />
                        Itens solicitados
                      </p>
                      {items.length === 0 ? (
                        <p className="text-xs text-stone-500">Sem itens detalhados</p>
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
                                    {item.com_acompanhamentos ? "Com batata e farofa" : "Sem batata e farofa"}
                                  </div>
                                ) : null}
                              </div>
                              <span className="tabular-nums text-xs font-bold text-stone-700">
                                {formatBRL(
                                  multiplyDecimalString(item.preco_unitario, item.quantidade)
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* Endereço e Observações gerais */}
                    {entry.endereco_entrega ? (
                      <p className="flex items-start gap-2 rounded-xl bg-amber-50/70 px-3 py-2 text-sm text-stone-800">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
                        <span>
                          <strong className="font-bold">Endereço:</strong>{" "}
                          {entry.endereco_entrega}
                        </span>
                      </p>
                    ) : null}

                    {entry.observacoes ? (
                      <p className="rounded-xl bg-stone-50 px-3 py-2 text-sm text-stone-700">
                        <strong className="font-semibold">Obs. do pedido:</strong>{" "}
                        {entry.observacoes}
                      </p>
                    ) : null}

                    {/* Resumo financeiro */}
                    {entry.valor_total !== undefined ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2 text-xs">
                        <div className="space-x-3 text-stone-600">
                          {isDelivery ? (
                            <span>
                              Entrega:{" "}
                              <strong className="tabular-nums text-stone-900">
                                {formatBRL(feeStr)}
                              </strong>
                            </span>
                          ) : null}
                          <span>
                            Total:{" "}
                            <strong className="tabular-nums text-sm font-extrabold text-stone-900">
                              {formatBRL(totalStr)}
                            </strong>
                          </span>
                        </div>
                        <span
                          className={`tabular-nums font-bold ${
                            remainingCents <= 0
                              ? "text-emerald-700"
                              : hasAllowedCardOnDelivery
                                ? "text-sky-800"
                                : "text-amber-800"
                          }`}
                        >
                          {remainingCents <= 0
                            ? `Pago (${formatBRL(paidStr)})`
                            : hasAllowedCardOnDelivery
                              ? `Cartão na entrega (${formatBRL(pendingCardStr)})`
                              : `Pago ${formatBRL(paidStr)} · Falta ${formatBRL(remainingCents)}`}
                        </span>
                      </div>
                    ) : null}

                    {lockedBySchedule ? (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                        Aguardando janela de 30 min (faltam cerca de {minsToPrep} min para liberar preparo).
                      </p>
                    ) : null}

                    {lockedByPayment ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900">
                        <span>
                          Falta pagamento ({formatBRL(remainingCents)}) antes de liberar o pedido.
                        </span>
                        <button
                          type="button"
                          onClick={() => openQuickPayment(entry, remainingCents)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-emerald-800"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Receber agora
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2 px-5 pb-5">
                  <div className="flex flex-wrap gap-2">
                    {remainingCents > 0 && !hasAllowedCardOnDelivery && !lockedByPayment ? (
                      <button
                        type="button"
                        onClick={() => openQuickPayment(entry, remainingCents)}
                        className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-900 transition hover:bg-emerald-100"
                      >
                        <CreditCard className="h-4 w-4" />
                        Receber {formatBRL(remainingCents)}
                      </button>
                    ) : null}
                    {isDelivery ? (
                      <button
                        type="button"
                        onClick={() => void handleCopyJuma(entry)}
                        className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-950 transition hover:bg-amber-100"
                      >
                        <Copy className="h-4 w-4" />
                        Copiar p/ Juma
                      </button>
                    ) : null}
                  </div>

                  {next ? (
                    <button
                      type="button"
                      disabled={busyId === entry.id || lockedBySchedule || lockedByPayment}
                      onClick={() => void handleAdvance(entry)}
                      className="flex min-h-12 w-full items-center justify-center rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 py-3 text-sm font-bold text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-600"
                    >
                      {busyId === entry.id
                        ? "Atualizando..."
                        : lockedByPayment
                          ? `${next.label} (Falta Pagamento)`
                          : next.label}
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Rápido de Pagamento direto na Fila */}
      <Modal
        open={payEntry !== null}
        onClose={() => setPayEntry(null)}
        title={payEntry ? `Receber Pagamento — Pedido #${payEntry.numero}` : ""}
        subtitle={
          payEntry
            ? `Cliente: ${payEntry.cliente_nome || "Não informado"} · Total: ${formatBRL(payEntry.valor_total ?? "0.00")}`
            : undefined
        }
      >
        {payEntry ? (
          <form onSubmit={handleQuickPayment} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-stone-700">
                Forma de pagamento
              </label>
              <div
                className={`grid gap-2 ${
                  payEntry.tipo_entrega === "retirada" ? "grid-cols-3" : "grid-cols-2"
                }`}
              >
                {(payEntry.tipo_entrega === "retirada"
                  ? (["pix", "cartao", "dinheiro"] as const)
                  : (["pix", "cartao"] as const)
                ).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPayForma(method)}
                    className={`min-h-11 rounded-xl border text-sm font-bold transition ${
                      payForma === method
                        ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                        : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                    }`}
                  >
                    {getPaymentMethodLabel(method)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="queue-pay-valor" className="mb-1 block text-xs font-bold text-stone-700">
                Valor (R$)
              </label>
              <input
                id="queue-pay-valor"
                type="text"
                inputMode="numeric"
                required
                value={payValor}
                onChange={(e) => setPayValor(formatBankMoneyInput(e.target.value))}
                placeholder="0,00"
                className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3.5 text-sm outline-none focus:border-[#C8281E]"
              />
            </div>

            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-sm font-semibold text-stone-800">
              <input
                type="checkbox"
                checked={payConfirmado}
                onChange={(e) => setPayConfirmado(e.target.checked)}
                className="h-4 w-4 accent-[#C8281E]"
              />
              <span>
                {payForma === "cartao" && payEntry.tipo_entrega === "delivery"
                  ? "Já foi pago (desmarque se o motoboy vai levar maquininha na entrega)"
                  : "Confirmar pagamento imediatamente"}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayEntry(null)}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPayment}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-sm font-extrabold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Check className="h-4 w-4" />
                {savingPayment
                  ? "Salvando..."
                  : payConfirmado
                    ? "Confirmar Recebimento"
                    : "Lançar Cartão na Entrega"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
