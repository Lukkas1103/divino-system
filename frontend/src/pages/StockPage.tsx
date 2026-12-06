import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRightLeft,
  Boxes,
  Calendar,
  Flame,
  MinusCircle,
  PlusCircle,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorBanner } from "../components/States";
import {
  getPlaceLabel,
  getStockTypeLabel,
  MovementBadge,
} from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import {
  formatDateOnlyBR,
  formatDateTimeBR,
  getSaoPauloDateString,
} from "../lib/datetime";
import type { Place, Product, StockAvailability, StockMovement } from "../types/api";

type ActionKind = "transferencia" | "entrada" | "saida" | "ajuste";

function allowedPlacesForProduct(product: Product | undefined): Place[] {
  if (!product) {
    return [];
  }
  if (product.tipo_estoque === "frango") {
    return ["congelado", "frangueira"];
  }
  if (product.tipo_estoque === "geral") {
    return ["geral"];
  }
  return [];
}

export function StockPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();

  const [stock, setStock] = useState<StockAvailability[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalKind, setModalKind] = useState<ActionKind | null>(null);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [place, setPlace] = useState<Place>("congelado");
  const [adjustDirection, setAdjustDirection] = useState<"entrada" | "saida">("entrada");
  const [quantity, setQuantity] = useState("1");
  const [motivo, setMotivo] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [zeroModalOpen, setZeroModalOpen] = useState(false);
  const [zeroTarget, setZeroTarget] = useState<StockAvailability | null>(null);
  const [zeroMotivo, setZeroMotivo] = useState("Fechamento do dia / Zerar estoque");
  const [zeroing, setZeroing] = useState(false);
  const [quickRestocking, setQuickRestocking] = useState(false);

  const todayDate = useMemo(() => getSaoPauloDateString(0), []);
  const minHistoryDate = useMemo(() => getSaoPauloDateString(-14), []);
  const [historyDate, setHistoryDate] = useState<string>(() => getSaoPauloDateString(0));

  const loadStock = useCallback(async (targetDate = historyDate) => {
    setLoading(true);
    try {
      const [stockData, movData, prodData] = await Promise.all([
        api.stock.list(),
        api.stock.movements(undefined, 100, targetDate),
        api.products.list(),
      ]);
      const activeProductIds = new Set(prodData.filter((p) => p.ativo).map((p) => p.id));
      setStock(stockData.filter((row) => activeProductIds.has(row.produto_id)));
      setMovements(movData);
      setProducts(prodData);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erro ao carregar estoque.");
    } finally {
      setLoading(false);
    }
  }, [historyDate]);

  useEffect(() => {
    void loadStock(historyDate);
  }, [loadStock, historyDate]);

  const controlledProducts = useMemo(
    () => products.filter((p) => p.ativo && p.tipo_estoque !== "sem_controle"),
    [products]
  );

  const chickenProducts = useMemo(
    () => products.filter((p) => p.ativo && p.tipo_estoque === "frango"),
    [products]
  );

  const openMovementModal = useCallback(
    (kind: ActionKind) => {
      const list = kind === "transferencia" ? chickenProducts : controlledProducts;
      const first = list[0];
      setSelectedProductId(first?.id ?? "");
      const places = allowedPlacesForProduct(first);
      setPlace(places[0] ?? "geral");
      setAdjustDirection("entrada");
      setQuantity(kind === "transferencia" ? "4" : "1");
      setMotivo("");
      setModalKind(kind);
    },
    [chickenProducts, controlledProducts]
  );

  useEffect(() => {
    if (searchParams.get("acao") === "abastecer" && !loading && chickenProducts.length > 0) {
      openMovementModal("transferencia");
      setSearchParams({});
    }
  }, [searchParams, setSearchParams, loading, chickenProducts.length, openMovementModal]);

  const productNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set(p.id, p.nome);
    }
    return map;
  }, [products]);

  const modalProducts =
    modalKind === "transferencia" ? chickenProducts : controlledProducts;

  const selectedProduct = modalProducts.find((p) => p.id === selectedProductId);
  const availablePlaces = allowedPlacesForProduct(selectedProduct);

  function handleSelectProduct(productId: string) {
    setSelectedProductId(productId);
    const prod = modalProducts.find((p) => p.id === productId);
    const places = allowedPlacesForProduct(prod);
    if (places.length > 0 && !places.includes(place)) {
      setPlace(places[0]);
    }
  }

  async function handleSubmitMovement(event: FormEvent) {
    event.preventDefault();
    if (!modalKind || !selectedProductId) {
      return;
    }
    const qty = Number.parseInt(quantity, 10);
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast("Informe uma quantidade inteira maior que zero.", "error");
      return;
    }

    if ((modalKind === "saida" || modalKind === "ajuste") && !motivo.trim()) {
      showToast("Informe o motivo da saída ou ajuste.", "error");
      return;
    }

    let origem: Place | null = null;
    let destino: Place | null = null;

    if (modalKind === "entrada") {
      destino = place;
    } else if (modalKind === "saida") {
      origem = place;
    } else if (modalKind === "transferencia") {
      origem = "congelado";
      destino = "frangueira";
    } else if (modalKind === "ajuste") {
      if (adjustDirection === "entrada") {
        destino = place;
      } else {
        origem = place;
      }
    }

    setSubmitting(true);
    try {
      await api.stock.move({
        produto_id: selectedProductId,
        origem,
        destino,
        quantidade: qty,
        tipo: modalKind,
        motivo: motivo.trim() || null,
      });
      setModalKind(null);
      showToast("Movimentação de estoque registrada.", "success");
      await loadStock();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Falha ao registrar movimentação.",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  }

  const hasAvailableToZero = useMemo(
    () => stock.some((row) => row.sem_reserva > 0),
    [stock]
  );

  const chickenTotals = useMemo(() => {
    let congelados = 0;
    let frangueira = 0;
    let semReserva = 0;
    let hasRows = false;
    for (const row of stock) {
      if (row.tipo_estoque !== "frango") {
        continue;
      }
      hasRows = true;
      if (row.local === "congelado") {
        congelados += row.quantidade_fisica;
      } else if (row.local === "frangueira") {
        frangueira += row.quantidade_fisica;
        semReserva += row.sem_reserva;
      }
    }
    return { congelados, frangueira, semReserva, hasRows };
  }, [stock]);

  async function handleQuickSkewerRestock() {
    const primaryChicken = chickenProducts[0];
    if (!primaryChicken || quickRestocking) {
      return;
    }
    setQuickRestocking(true);
    try {
      await api.stock.move({
        produto_id: primaryChicken.id,
        origem: "congelado",
        destino: "frangueira",
        quantidade: 4,
        tipo: "transferencia",
        motivo: "Abastecimento rápido (+1 espeto / 4 frangos)",
      });
      showToast("Frangueira abastecida com +4 frangos (1 espeto)!", "success");
      await loadStock();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Não foi possível abastecer +4 frangos.",
        "error"
      );
    } finally {
      setQuickRestocking(false);
    }
  }

  function openZeroModal(row: StockAvailability | null) {
    setZeroTarget(row);
    setZeroMotivo("Fechamento do dia / Zerar estoque");
    setZeroModalOpen(true);
  }

  async function handleConfirmZero(event: FormEvent) {
    event.preventDefault();
    setZeroing(true);
    try {
      const res = await api.stock.zero(
        zeroTarget
          ? {
              produto_id: zeroTarget.produto_id,
              local: zeroTarget.local,
              motivo: zeroMotivo.trim() || "Zerar estoque",
            }
          : {
              motivo: zeroMotivo.trim() || "Zerar estoque",
            }
      );
      setZeroModalOpen(false);
      setZeroTarget(null);
      if (res.unidades_removidas === 0) {
        showToast(
          res.unidades_mantidas_por_reserva > 0
            ? "Nenhum saldo livre para zerar (apenas unidades reservadas em pedidos ativos)."
            : "O estoque já está zerado.",
          "info"
        );
      } else if (res.unidades_mantidas_por_reserva > 0) {
        showToast(
          `Estoque livre zerado (${res.unidades_removidas} un. removidas). ${res.unidades_mantidas_por_reserva} un. foram mantidas por estarem reservadas em pedidos ativos.`,
          "warning"
        );
      } else {
        showToast(
          `Estoque zerado com sucesso (${res.unidades_removidas} un. removidas).`,
          "success"
        );
      }
      await loadStock();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Falha ao zerar estoque.",
        "error"
      );
    } finally {
      setZeroing(false);
    }
  }

  const modalTitle: Record<ActionKind, string> = {
    transferencia: "Abastecer Frangueira (Congelado → Frangueira)",
    entrada: "Entrada de Estoque",
    saida: "Saída Manual de Estoque",
    ajuste: "Ajuste / Correção Justificada",
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">Estoque</h1>
          <p className="text-sm text-stone-600">
            Saldos físicos por local, reservas ativas e histórico de movimentações.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadStock()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50"
        >
          <RefreshCw className="h-4 w-4" />
          Atualizar
        </button>
      </div>

      {/* Alerta de estoque baixo (≤ 15 na frangueira e 0 congelados) */}
      {!loading &&
      chickenTotals.hasRows &&
      chickenTotals.frangueira <= 15 &&
      chickenTotals.congelados === 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-950"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-extrabold">Atenção: Estoque de frangos baixo!</p>
              <p className="text-xs font-semibold text-amber-900/90">
                Restam apenas <strong>{chickenTotals.frangueira}</strong> frango(s) na frangueira (
                {chickenTotals.semReserva} sem reserva) e <strong>0 congelados</strong> no freezer.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openMovementModal("entrada")}
            className="min-h-10 rounded-xl bg-amber-700 px-3.5 text-xs font-extrabold text-white hover:bg-amber-800"
          >
            Lançar entrada
          </button>
        </div>
      ) : null}

      {/* Ações rápidas do dia a dia */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => void handleQuickSkewerRestock()}
          disabled={
            chickenProducts.length === 0 || quickRestocking || chickenTotals.congelados < 4
          }
          title={
            chickenTotals.congelados < 4
              ? "Necessário ao menos 4 frangos congelados no freezer"
              : "Transferir 4 frangos (1 espeto) do freezer para a frangueira"
          }
          className="col-span-2 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 py-3 text-sm font-extrabold text-white shadow-xs transition hover:brightness-105 disabled:opacity-50 lg:col-span-1"
        >
          <Flame className="h-4 w-4 shrink-0" />
          {quickRestocking ? "Abastecendo..." : "+4 Frangueira (1 espeto)"}
        </button>
        <button
          type="button"
          onClick={() => openMovementModal("transferencia")}
          disabled={chickenProducts.length === 0}
          className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#F5B82E] bg-[#FFF3E6] px-4 py-3 text-sm font-bold text-[#C8281E] shadow-2xs hover:bg-orange-100 disabled:opacity-50"
        >
          <ArrowRightLeft className="h-4 w-4 shrink-0" />
          Abastecer Frangueira
        </button>
        <button
          type="button"
          onClick={() => openMovementModal("entrada")}
          disabled={controlledProducts.length === 0}
          className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-950 hover:bg-emerald-100 disabled:opacity-50"
        >
          <PlusCircle className="h-4 w-4 shrink-0" />
          Entrada
        </button>
        <button
          type="button"
          onClick={() => openMovementModal("saida")}
          disabled={controlledProducts.length === 0}
          className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-950 hover:bg-rose-100 disabled:opacity-50"
        >
          <MinusCircle className="h-4 w-4 shrink-0" />
          Saída Manual
        </button>
        <button
          type="button"
          onClick={() => openMovementModal("ajuste")}
          disabled={controlledProducts.length === 0}
          className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm font-bold text-sky-950 hover:bg-sky-100 disabled:opacity-50"
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0" />
          Ajuste / Correção
        </button>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadStock()} /> : null}

      {/* Saldos atuais */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-stone-900">Saldos por Produto e Local</h2>
        {loading ? (
          <div className="h-40 animate-pulse rounded-2xl border border-stone-200 bg-white" />
        ) : stock.length === 0 ? (
          <EmptyState
            title="Nenhum saldo registrado ainda"
            description="Registre uma entrada de estoque ou abasteça a frangueira para iniciar os saldos."
            icon={<Boxes className="h-8 w-8" />}
          />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#F4DFD1] bg-white shadow-[0_2px_10px_-3px_rgba(154,42,18,0.06)]">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-xs font-bold uppercase tracking-wider text-stone-600">
                <tr>
                  <th className="px-4 py-3">Produto</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Local</th>
                  <th className="px-4 py-3 text-right">Físico</th>
                  <th className="px-4 py-3 text-right">Reservados</th>
                  <th className="px-4 py-3 text-right">Sem reserva</th>
                  <th className="px-4 py-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {stock.map((row) => (
                  <tr key={row.estoque_id} className="hover:bg-orange-50/30">
                    <td className="px-4 py-3 font-bold text-stone-900">{row.nome}</td>
                    <td className="px-4 py-3 text-stone-600">
                      {getStockTypeLabel(row.tipo_estoque)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-stone-800">
                      {getPlaceLabel(row.local)}
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right font-bold text-stone-900">
                      {row.quantidade_fisica}
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right text-amber-800">
                      {row.reservados}
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right font-extrabold text-emerald-800">
                      {row.sem_reserva}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={row.sem_reserva <= 0}
                        onClick={() => openZeroModal(row)}
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Zerar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Área discreta de fechamento / zeramento */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-stone-50/80 px-4 py-3">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-stone-600">
            Fechamento do Dia
          </p>
          <p className="text-xs text-stone-500">
            Zera saldos livres no fim do expediente (reservas de pedidos ativos permanecem protegidas).
          </p>
        </div>
        <button
          type="button"
          onClick={() => openZeroModal(null)}
          disabled={loading || !hasAvailableToZero}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Zerar Estoque Livre
        </button>
      </section>

      {/* Histórico */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              {historyDate === todayDate
                ? "Histórico de Hoje"
                : `Histórico de ${formatDateOnlyBR(historyDate)}`}
            </h2>
            <p className="text-xs text-stone-500">
              Exibe apenas o dia selecionado (hoje ou até 14 dias anteriores).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="stock-history-date"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700"
            >
              <Calendar className="h-4 w-4 text-[#C8281E]" />
              <span>Dia:</span>
              <input
                id="stock-history-date"
                type="date"
                min={minHistoryDate}
                max={todayDate}
                value={historyDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val && val >= minHistoryDate && val <= todayDate) {
                    setHistoryDate(val);
                  }
                }}
                className="tabular-nums bg-transparent font-bold text-stone-900 outline-none"
              />
            </label>
            {historyDate !== todayDate ? (
              <button
                type="button"
                onClick={() => setHistoryDate(todayDate)}
                className="min-h-9 rounded-xl border border-[#F5B82E] bg-[#FFF3E6] px-3 text-xs font-bold text-[#C8281E] hover:bg-orange-100"
              >
                Voltar para hoje
              </button>
            ) : null}
          </div>
        </div>
        {movements.length === 0 ? (
          <p className="rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-500">
            {historyDate === todayDate
              ? "Nenhuma movimentação registrada hoje."
              : `Nenhuma movimentação registrada em ${formatDateOnlyBR(historyDate)}.`}
          </p>
        ) : (
          <div className="space-y-2">
            {movements.map((mov) => (
              <div
                key={mov.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <MovementBadge type={mov.tipo} />
                    <span className="font-bold text-stone-900">
                      {productNameMap.get(mov.produto_id) ?? "Produto"}
                    </span>
                    <span className="tabular-nums text-sm font-extrabold text-[#C8281E]">
                      {mov.quantidade} un.
                    </span>
                  </div>
                  <p className="text-xs text-stone-600">
                    Origem: <strong>{getPlaceLabel(mov.origem)}</strong> → Destino:{" "}
                    <strong>{getPlaceLabel(mov.destino)}</strong>
                    {mov.motivo ? ` · Motivo: ${mov.motivo}` : ""}
                  </p>
                </div>
                <span className="tabular-nums text-xs text-stone-500">
                  {formatDateTimeBR(mov.criado_em)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal de movimentação */}
      <Modal
        open={modalKind !== null}
        onClose={() => setModalKind(null)}
        title={modalKind ? modalTitle[modalKind] : ""}
      >
        {modalKind ? (
          <form onSubmit={handleSubmitMovement} className="space-y-4">
            <div>
              <label htmlFor="mov-produto" className="mb-1 block text-xs font-semibold text-stone-700">
                Produto
              </label>
              <select
                id="mov-produto"
                value={selectedProductId}
                onChange={(e) => handleSelectProduct(e.target.value)}
                required
                className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
              >
                {modalProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome} ({getStockTypeLabel(p.tipo_estoque)})
                  </option>
                ))}
              </select>
            </div>

            {modalKind === "ajuste" ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Sentido do ajuste
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustDirection("entrada")}
                    className={`min-h-10 rounded-xl border text-sm font-bold ${
                      adjustDirection === "entrada"
                        ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                        : "border-stone-300 bg-white text-stone-700"
                    }`}
                  >
                    Adicionar (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustDirection("saida")}
                    className={`min-h-10 rounded-xl border text-sm font-bold ${
                      adjustDirection === "saida"
                        ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                        : "border-stone-300 bg-white text-stone-700"
                    }`}
                  >
                    Remover (-)
                  </button>
                </div>
              </div>
            ) : null}

            {modalKind !== "transferencia" ? (
              <div>
                <label htmlFor="mov-local" className="mb-1 block text-xs font-semibold text-stone-700">
                  Local
                </label>
                <select
                  id="mov-local"
                  value={place}
                  onChange={(e) => setPlace(e.target.value as Place)}
                  className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
                >
                  {availablePlaces.map((loc) => (
                    <option key={loc} value={loc}>
                      {getPlaceLabel(loc)}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
                Transferência direta do freezer (<strong>Congelado</strong>) para a{" "}
                <strong>Frangueira</strong>.
              </p>
            )}

            <div>
              <label htmlFor="mov-qtd" className="mb-1 block text-xs font-semibold text-stone-700">
                Quantidade
              </label>
              {modalKind === "transferencia" ? (
                <div className="mb-2 grid grid-cols-4 gap-2">
                  {[
                    { qty: 4, label: "+4 (1 esp.)" },
                    { qty: 8, label: "+8 (2 esp.)" },
                    { qty: 12, label: "+12 (3 esp.)" },
                    { qty: 16, label: "+16 (4 esp.)" },
                  ].map((opt) => (
                    <button
                      key={opt.qty}
                      type="button"
                      onClick={() => setQuantity(String(opt.qty))}
                      className={`min-h-10 rounded-xl border px-2 text-xs font-extrabold transition ${
                        quantity === String(opt.qty)
                          ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                          : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <input
                id="mov-qtd"
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="mov-motivo" className="mb-1 block text-xs font-semibold text-stone-700">
                Motivo {modalKind === "saida" || modalKind === "ajuste" ? "*" : "(opcional)"}
              </label>
              <input
                id="mov-motivo"
                type="text"
                required={modalKind === "saida" || modalKind === "ajuste"}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder={
                  modalKind === "saida" || modalKind === "ajuste"
                    ? "Obrigatório para saída ou correção"
                    : "Ex.: compra de fornecedor, reposição da manhã"
                }
                className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalKind(null)}
                className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white"
              >
                {submitting ? "Salvando..." : "Confirmar movimentação"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Modal confirmar Zerar Estoque */}
      <Modal
        open={zeroModalOpen}
        onClose={() => setZeroModalOpen(false)}
        title={
          zeroTarget
            ? `Zerar ${zeroTarget.nome} (${getPlaceLabel(zeroTarget.local)})?`
            : "Zerar todo o estoque?"
        }
        subtitle={
          zeroTarget
            ? `Serão removidas ${zeroTarget.sem_reserva} unidade(s) sem reserva deste item. Unidades já reservadas em pedidos ativos não são apagadas.`
            : "Todos os saldos disponíveis (sem reserva) de todos os produtos ativos serão zerados com registro no histórico. Reservas de pedidos ativos permanecem protegidas."
        }
      >
        <form onSubmit={handleConfirmZero} className="space-y-4">
          <div>
            <label
              htmlFor="zero-motivo"
              className="mb-1 block text-xs font-semibold text-stone-700"
            >
              Motivo do zeramento
            </label>
            <input
              id="zero-motivo"
              type="text"
              required
              value={zeroMotivo}
              onChange={(e) => setZeroMotivo(e.target.value)}
              placeholder="Ex.: fechamento do dia, conferência de estoque"
              className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm outline-none focus:border-[#C8281E]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setZeroModalOpen(false)}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={zeroing}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-rose-600 px-5 text-sm font-extrabold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" />
              {zeroing
                ? "Zerando..."
                : zeroTarget
                  ? "Confirmar e zerar item"
                  : "Confirmar e zerar tudo"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
