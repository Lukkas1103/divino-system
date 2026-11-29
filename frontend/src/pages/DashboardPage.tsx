import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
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
import { formatBRL } from "../lib/money";
import type { DashboardResponse, OrderStatus, QueueEntry } from "../types/api";

const OPEN_STATUSES: Array<{ status: OrderStatus; label: string; accent: string }> = [
  { status: "confirmado", label: "Confirmados", accent: "border-sky-200 bg-sky-50/70" },
  { status: "em_preparacao", label: "Em preparação", accent: "border-amber-200 bg-amber-50/70" },
  { status: "pronto", label: "Prontos", accent: "border-emerald-200 bg-emerald-50/70" },
  { status: "saiu_para_entrega", label: "Saiu p/ entrega", accent: "border-indigo-200 bg-indigo-50/70" },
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
    return () => window.clearInterval(timer);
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            Painel Operacional
          </h1>
          <p className="text-sm text-stone-600">
            {lastUpdated
              ? `Atualizado às ${lastUpdated.toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}`
              : "Carregando situação da loja..."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => navigate("/estoque?acao=abastecer")}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-950 hover:bg-amber-100"
          >
            <Boxes className="h-4 w-4" />
            Abastecer Frangueira
          </button>
          <button
            type="button"
            onClick={() => navigate("/pedidos/novo")}
            className="hidden min-h-11 items-center gap-2 rounded-xl bg-[#9A3412] px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#7C2D12] sm:inline-flex"
          >
            <Plus className="h-4 w-4" />
            Novo Pedido
          </button>
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadData(true)} /> : null}

      {/* Estoque de Frangos */}
      <section aria-labelledby="chicken-stock-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="chicken-stock-heading" className="text-base font-bold text-stone-900">
            Controle de Frangos
          </h2>
          <p className="text-xs text-stone-500">
            Reservados no ato do pedido e mantidos até a saída/entrega (inclusive quando prontos).
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-sky-700">
              <span className="text-xs font-bold uppercase tracking-wider">Congelados</span>
              <Snowflake className="h-4 w-4" />
            </div>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-stone-900">
              {loading ? "—" : frangos.congelados}
            </p>
            <p className="mt-1 text-xs text-stone-500">No freezer</p>
          </div>

          <div className="rounded-2xl border border-orange-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-[#9A3412]">
              <span className="text-xs font-bold uppercase tracking-wider">Frangueira</span>
              <Flame className="h-4 w-4" />
            </div>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-stone-900">
              {loading ? "—" : frangos.frangueira}
            </p>
            <p className="mt-1 text-xs text-stone-500">Físico total na loja</p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-xs">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
              Reservados
            </span>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-stone-900">
              {loading ? "—" : frangos.reservados}
            </p>
            <p className="mt-1 text-xs text-stone-500">Confirmados / prontos na loja</p>
          </div>

          <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/60 p-4 shadow-xs">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">
              Sem reserva
            </span>
            <p className="tabular-nums mt-2 text-3xl font-extrabold text-emerald-950">
              {loading ? "—" : frangos.sem_reserva}
            </p>
            <p className="mt-1 text-xs font-medium text-emerald-800">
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
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#9A3412] hover:underline"
          >
            Ver todos <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#9A3412] hover:underline"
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
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 transition hover:border-orange-300 hover:shadow-xs sm:flex-row sm:items-center"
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
                          <User className="h-3.5 w-3.5 text-[#9A3412]" />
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
                        <p className="tabular-nums text-sm font-extrabold text-[#9A3412]">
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
