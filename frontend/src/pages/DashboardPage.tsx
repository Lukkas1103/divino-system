import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Clock,
  Flame,
  Plus,
  RefreshCw,
  Snowflake,
  User,
} from "lucide-react";
import { EmptyState, ErrorBanner } from "../components/States";
import { DeliveryBadge, OrderStatusBadge } from "../components/StatusBadge";
import { api, ApiError } from "../lib/api";
import { formatTimeBR } from "../lib/datetime";
import { onOrdersUpdated } from "../lib/events";
import { formatBRL } from "../lib/money";
import type { DashboardResponse, OrderStatus, QueueEntry } from "../types/api";

const OPEN_STATUSES: Array<{ status: OrderStatus; label: string; accent: string }> = [
  { status: "confirmado", label: "Confirmados", accent: "border-sky-300/90 bg-gradient-to-br from-sky-100/90 via-sky-50 to-[#F6F9FC]" },
  { status: "em_preparacao", label: "Em preparação", accent: "border-[#F5B82E]/90 bg-gradient-to-br from-[#FEF3C7] via-[#FFF9E6] to-[#FCF8EE]" },
  { status: "pronto", label: "Prontos", accent: "border-emerald-300/90 bg-gradient-to-br from-emerald-100/85 via-emerald-50 to-[#F2FAF6]" },
];

export function DashboardPage() {
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = useCallback(async (isManual = false) => {
    if (isManual) {
      setRefreshing(true);
    }
    try {
      const [dashData, queueData] = await Promise.all([api.dashboard(), api.queue()]);
      setDashboard(dashData);
      setQueue(queueData);
      setError(null);
      setLastUpdated(new Date());
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar o painel operacional."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
    const timer = window.setInterval(() => {
      void loadData(false);
    }, 30000);
    const unsubscribe = onOrdersUpdated(() => {
      void loadData(false);
    });
    return () => {
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [loadData]);

  const statusCounts = new Map<OrderStatus, number>();
  for (const item of dashboard?.pedidos_abertos ?? []) {
    statusCounts.set(item.status, item.quantidade);
  }

  const frangos = dashboard?.frangos ?? {
    congelados: 0,
    frangueira: 0,
    reservados: 0,
    sem_reserva: 0,
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Hero Divino Frango */}
      <div className="relative overflow-hidden rounded-3xl border border-[#F0E4DC] bg-gradient-to-r from-[#C8281E] via-[#D9381E] to-[#EA580C] p-5 text-white shadow-md sm:p-6">
        <div className="pointer-events-none absolute -top-16 -right-16 h-52 w-52 rounded-full bg-[#F5B82E]/25 blur-2xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="hidden h-14 w-14 shrink-0 overflow-hidden rounded-2xl border-2 border-[#F5B82E] bg-white p-0.5 shadow-md sm:block">
              <img
                src="/logo-divino-frango.jpg"
                alt="Logo Divino Frango"
                className="h-full w-full rounded-xl object-cover"
              />
            </div>
            <div>
              <h1 className="font-brand text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Painel Operacional
              </h1>
              <p className="mt-0.5 text-sm font-medium text-[#FDE68A]">
                {lastUpdated
                  ? `Atualizado às ${lastUpdated.toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}`
                  : "Carregando situação da loja..."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/25 bg-white/15 px-4 py-2 text-sm font-bold text-white backdrop-blur-xs transition hover:bg-white/25 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={() => navigate("/estoque?acao=abastecer")}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-extrabold text-[#B41E17] shadow-sm transition hover:bg-[#FFF9F2]"
            >
              <Boxes className="h-4 w-4 text-[#EA580C]" />
              Abastecer Frangueira
            </button>
            <button
              type="button"
              onClick={() => navigate("/pedidos/novo")}
              className="hidden min-h-11 items-center gap-2 rounded-xl bg-[#F5B82E] px-4 py-2 text-sm font-extrabold text-[#23120B] shadow-md transition hover:brightness-105 sm:inline-flex"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              Novo Pedido
            </button>
          </div>
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData(true)} /> : null}

      {/* Alerta de estoque baixo (≤ 15 na frangueira e 0 congelados) */}
      {!loading && dashboard && frangos.frangueira <= 15 && frangos.congelados === 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-sm font-semibold text-amber-950 shadow-2xs"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-extrabold">Estoque de frangos baixo!</p>
              <p className="text-xs font-semibold text-amber-900/90">
                Temos apenas <strong>{frangos.frangueira}</strong> frango(s) na frangueira (
                {frangos.sem_reserva} sem reserva) e <strong>nenhum congelado</strong> no freezer.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/estoque")}
            className="min-h-10 rounded-xl bg-amber-700 px-3.5 text-xs font-extrabold text-white hover:bg-amber-800"
          >
            Abrir Estoque
          </button>
        </div>
      ) : null}

      {/* Estoque de Frangos */}
      <section aria-labelledby="chicken-stock-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="chicken-stock-heading" className="font-brand text-lg font-extrabold text-[#23120B]">
            Controle de Frangos
          </h2>
          <p className="text-xs font-medium text-stone-600">
            Reservados no ato do pedido e mantidos até a saída/entrega (inclusive quando prontos).
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-2xl border border-sky-300/90 border-t-4 border-t-sky-500 bg-gradient-to-br from-sky-100/90 via-sky-50 to-[#F5F9FC] p-4 shadow-xs">
            <div className="flex items-center justify-between text-sky-800">
              <span className="text-xs font-extrabold uppercase tracking-wider">Congelados</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-200/70 text-sky-800">
                <Snowflake className="h-4 w-4" />
              </span>
            </div>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-[#23120B]">
              {loading ? "—" : frangos.congelados}
            </p>
            <p className="mt-1 text-xs font-semibold text-sky-900/75">No freezer</p>
          </div>

          <div className="rounded-2xl border border-orange-300/90 border-t-4 border-t-[#EA580C] bg-gradient-to-br from-[#FFE8D6] via-[#FFF4EB] to-[#FBF5F0] p-4 shadow-xs">
            <div className="flex items-center justify-between text-[#C8281E]">
              <span className="text-xs font-extrabold uppercase tracking-wider">Frangueira</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFD6B8] text-[#C8281E]">
                <Flame className="h-4 w-4" />
              </span>
            </div>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-[#23120B]">
              {loading ? "—" : frangos.frangueira}
            </p>
            <p className="mt-1 text-xs font-semibold text-[#9A3412]/80">Físico total na loja</p>
          </div>

          <div className="rounded-2xl border border-[#F5B82E]/90 border-t-4 border-t-[#EAB308] bg-gradient-to-br from-[#FEF3C7] via-[#FFF8DB] to-[#FBF7EB] p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#B45309]">
                Reservados
              </span>
              <span className="h-2.5 w-2.5 rounded-full bg-[#EAB308]" />
            </div>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-[#23120B]">
              {loading ? "—" : frangos.reservados}
            </p>
            <p className="mt-1 text-xs font-semibold text-[#92400E]/80">Confirmados / prontos na loja</p>
          </div>

          <div className="rounded-2xl border-2 border-emerald-400 bg-gradient-to-br from-emerald-100/90 via-emerald-50 to-[#F1FAF5] p-4 shadow-sm">
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
              Sem reserva
            </span>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-emerald-950">
              {loading ? "—" : frangos.sem_reserva}
            </p>
            <p className="mt-1 text-xs font-bold text-emerald-800">
              Disponível para novos pedidos
            </p>
          </div>
        </div>
      </section>

      {/* Pedidos Abertos */}
      <section aria-labelledby="open-orders-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="open-orders-heading" className="text-base font-bold text-stone-900">
            Pedidos em Andamento
          </h2>
          <Link
            to="/pedidos"
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#C8281E] hover:underline"
          >
            Ver todos <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {OPEN_STATUSES.map((item) => (
            <button
              key={item.status}
              type="button"
              onClick={() => navigate(`/pedidos?status=${item.status}`)}
              className={`rounded-2xl border p-4 text-left transition hover:shadow-sm active:scale-[0.99] ${item.accent}`}
            >
              <p className="text-xs font-bold uppercase tracking-wider text-stone-600">
                {item.label}
              </p>
              <p className="tabular-nums mt-2 text-3xl font-extrabold text-stone-900">
                {loading ? "—" : statusCounts.get(item.status) ?? 0}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Prévia da Fila */}
      <section aria-labelledby="queue-preview-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="queue-preview-heading" className="text-base font-bold text-stone-900">
            Próximos na Fila de Preparação
          </h2>
          <Link
            to="/fila"
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#C8281E] hover:underline"
          >
            Abrir fila completa <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {!loading && queue.length === 0 ? (
          <EmptyState
            title="Nenhum pedido na fila agora"
            description="Quando houver pedidos confirmados, em preparação, prontos ou em rota, eles aparecerão aqui."
            icon={<Clock className="h-8 w-8" />}
          />
        ) : (
          <div className="space-y-2.5">
            {queue.slice(0, 5).map((entry) => {
              const items = entry.itens ?? [];
              return (
                <Link
                  key={entry.id}
                  to={`/pedidos/${entry.id}`}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 transition hover:border-[#F5B82E] hover:shadow-xs sm:flex-row sm:items-center"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular-nums text-base font-extrabold text-stone-900">
                        #{entry.numero}
                      </span>
                      <OrderStatusBadge status={entry.status} />
                      <DeliveryBadge type={entry.tipo_entrega} />
                      {entry.cliente_nome ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-stone-800">
                          <User className="h-3.5 w-3.5 text-[#C8281E]" />
                          {entry.cliente_nome}
                        </span>
                      ) : null}
                    </div>

                    {items.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 text-xs text-stone-800">
                        {items.map((it) => (
                          <span
                            key={it.id}
                            className="rounded-lg bg-stone-100 px-2 py-0.5 font-semibold"
                          >
                            {it.quantidade}x {it.produto_nome}
                            {it.observacoes ? ` (${it.observacoes})` : ""}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {entry.endereco_entrega ? (
                      <p className="text-sm text-stone-600">{entry.endereco_entrega}</p>
                    ) : null}
                    {entry.observacoes ? (
                      <p className="text-xs font-medium text-stone-500">Obs: {entry.observacoes}</p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-4 text-right text-xs text-stone-600">
                    {entry.valor_total !== undefined ? (
                      <div>
                        <p className="font-semibold text-stone-500">Total</p>
                        <p className="tabular-nums text-sm font-extrabold text-[#C8281E]">
                          {formatBRL(entry.valor_total)}
                        </p>
                      </div>
                    ) : null}
                    <div>
                      <p className="font-semibold text-stone-500">Preparo previsto</p>
                      <p className="tabular-nums text-sm font-bold text-stone-900">
                        {entry.horario_previsto_preparacao
                          ? formatTimeBR(entry.horario_previsto_preparacao)
                          : "Imediato"}
                      </p>
                    </div>
                    {entry.horario_agendado ? (
                      <div>
                        <p className="font-semibold text-stone-500">Agendado</p>
                        <p className="tabular-nums text-sm font-bold text-stone-900">
                          {formatTimeBR(entry.horario_agendado)}
                        </p>
                      </div>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
