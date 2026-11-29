import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Clock,
  Edit3,
  Flame,
  MapPin,
  Phone,
  RefreshCw,
  User,
  UtensilsCrossed,
} from "lucide-react";
import { EmptyState, ErrorBanner } from "../components/States";
import {
  DeliveryBadge,
  getOriginLabel,
  OrderStatusBadge,
} from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import { formatTimeBR, minutesUntil } from "../lib/datetime";
import { formatBRL, multiplyDecimalString, subtractCents } from "../lib/money";
import type { QueueEntry } from "../types/api";

function getNextAction(entry: QueueEntry): {
  label: string;
  action: (id: string) => Promise<unknown>;
} | null {
  switch (entry.status) {
    case "confirmado":
      return { label: "Iniciar Preparação", action: api.orders.prepare };
    case "em_preparacao":
      return { label: "Marcar Pronto", action: api.orders.ready };
    case "pronto":
      return entry.tipo_entrega === "delivery"
        ? { label: "Saiu para Entrega", action: api.orders.depart }
        : { label: "Concluir Retirada", action: api.orders.conclude };
    case "saiu_para_entrega":
      return { label: "Concluir Entrega", action: api.orders.conclude };
    default:
      return null;
  }
}

export function QueuePage() {
  const { showToast } = useToast();
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    return () => window.clearInterval(timer);
  }, [loadQueue]);

  async function handleAdvance(entry: QueueEntry) {
    const next = getNextAction(entry);
    if (!next || busyId) {
      return;
    }
    setBusyId(entry.id);
    try {
      await next.action(entry.id);
      showToast(`Pedido #${entry.numero} atualizado.`, "success");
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

      {error ? <ErrorBanner message={error} onRetry={() => void loadQueue(true)} /> : null}

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[1, 2, 3, 4].map((skeleton) => (
            <div
              key={skeleton}
              className="h-56 animate-pulse rounded-2xl border border-stone-200 bg-white"
            />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          title="Fila vazia no momento"
          description="Todos os pedidos ativos já foram concluídos ou ainda não há pedidos confirmados."
          icon={<Flame className="h-9 w-9" />}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {entries.map((entry) => {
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
            const feeStr = entry.taxa_entrega ?? "0.00";
            const remainingCents = subtractCents(totalStr, paidStr);

            return (
              <article
                key={entry.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
              >
                <div className="space-y-3.5">
                  {/* Topo do Card: Número, Status, Tipo de Entrega e Links */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular-nums text-xl font-extrabold text-stone-900">
                        #{entry.numero}
                      </span>
                      <OrderStatusBadge status={entry.status} />
                      <DeliveryBadge type={entry.tipo_entrega} />
                      {entry.origem ? (
                        <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-700">
                          {getOriginLabel(entry.origem)}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-3">
                      <Link
                        to={`/pedidos/${entry.id}?editar=1`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-stone-700 hover:text-[#9A3412]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Editar
                      </Link>
                      <Link
                        to={`/pedidos/${entry.id}`}
                        className="text-sm font-semibold text-[#9A3412] hover:underline"
                      >
                        Ver detalhes
                      </Link>
                    </div>
                  </div>

                  {/* Cliente */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-3.5 py-2.5 text-sm">
                    <div className="flex items-center gap-2 font-bold text-stone-900">
                      <User className="h-4 w-4 text-[#9A3412]" />
                      <span>{entry.cliente_nome || "Cliente não informado"}</span>
                    </div>
                    {entry.cliente_telefone ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600">
                        <Phone className="h-3.5 w-3.5" />
                        {entry.cliente_telefone}
                      </span>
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
                      <UtensilsCrossed className="h-3.5 w-3.5 text-[#9A3412]" />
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
                                  <span className="inline-block rounded-md bg-orange-100 px-2 py-0.5 text-xs font-bold text-[#9A3412]">
                                    {item.observacoes}
                                  </span>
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
                    <p className="flex items-start gap-2 text-sm text-stone-700">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#9A3412]" />
                      <span>
                        <strong className="font-semibold">Entrega:</strong>{" "}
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
                        {entry.tipo_entrega === "delivery" ? (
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
                          remainingCents <= 0 ? "text-emerald-700" : "text-amber-800"
                        }`}
                      >
                        {remainingCents <= 0
                          ? `Pago (${formatBRL(paidStr)})`
                          : `Pago ${formatBRL(paidStr)} · Falta ${formatBRL(remainingCents)}`}
                      </span>
                    </div>
                  ) : null}

                  {lockedBySchedule ? (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                      Aguardando janela de 30 min (faltam cerca de {minsToPrep} min para liberar preparo).
                    </p>
                  ) : null}
                </div>

                {next ? (
                  <button
                    type="button"
                    disabled={busyId === entry.id || lockedBySchedule}
                    onClick={() => void handleAdvance(entry)}
                    className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#9A3412] px-4 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-[#7C2D12] disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-600"
                  >
                    {busyId === entry.id ? "Atualizando..." : next.label}
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
