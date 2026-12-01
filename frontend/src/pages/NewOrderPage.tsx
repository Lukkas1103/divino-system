import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Minus, Plus, Search, UserPlus } from "lucide-react";
import { Modal } from "../components/Modal";
import { ErrorBanner } from "../components/States";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import {
  buildChickenObservation,
  getInitialCut,
  getProductCutRule,
  hasCutSelector,
  type ChickenCut,
} from "../lib/chickenCut";
import { buildTodaySaoPauloISO } from "../lib/datetime";
import { chickenUnitPrice, hasChickenSides } from "../lib/chickenSides";
import {
  formatBRL,
  multiplyDecimalString,
  parseUserMoneyInput,
  sumDecimalStrings,
} from "../lib/money";
import type {
  Customer,
  DeliveryType,
  OrderOrigin,
  Product,
  StockAvailability,
} from "../types/api";

interface DraftCartItem {
  product: Product;
  quantidade: number;
  cut: ChickenCut | null;
  observacoes: string;
  com_acompanhamentos: boolean;
}

export function NewOrderPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [stockList, setStockList] = useState<StockAvailability[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [clienteId, setClienteId] = useState<string>("");
  const [clienteNome, setClienteNome] = useState("");
  const [clienteTelefone, setClienteTelefone] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [origem, setOrigem] = useState<OrderOrigin>("presencial");
  const [tipoEntrega, setTipoEntrega] = useState<DeliveryType>("retirada");
  const [enderecoEntrega, setEnderecoEntrega] = useState("");
  const [taxaInput, setTaxaInput] = useState("0,00");
  const [horarioInput, setHorarioInput] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [productSearch, setProductSearch] = useState("");

  const [cart, setCart] = useState<Record<string, DraftCartItem>>({});
  const [preferredCutByProduct, setPreferredCutByProduct] = useState<
    Record<string, ChickenCut>
  >({});
  const [preferredSidesByProduct, setPreferredSidesByProduct] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  const loadFormData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, stock, custs] = await Promise.all([
        api.products.list(true),
        api.stock.list(),
        api.customers.list(200),
      ]);
      setProducts(prods);
      setStockList(stock);
      setCustomers(custs);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : "Erro ao carregar cardápio e estoque."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFormData();
  }, [loadFormData]);

  const stockByProduct = useMemo(() => {
    const map = new Map<string, StockAvailability>();
    for (const row of stockList) {
      if (
        (row.tipo_estoque === "frango" && row.local === "frangueira") ||
        (row.tipo_estoque === "geral" && row.local === "geral")
      ) {
        map.set(row.produto_id, row);
      }
    }
    return map;
  }, [stockList]);

  const filteredCustomers = useMemo(() => {
    const q = customerFilter.trim().toLowerCase();
    if (!q) {
      return customers;
    }
    return customers.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) ||
        (c.telefone ?? "").toLowerCase().includes(q)
    );
  }, [customers, customerFilter]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) {
      return products;
    }
    return products.filter(
      (p) =>
        p.nome.toLowerCase().includes(q) ||
        (p.descricao ?? "").toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const cartItems = useMemo(() => Object.values(cart), [cart]);

  const deliveryFeeDecimal = useMemo(() => {
    if (tipoEntrega === "retirada") {
      return "0.00";
    }
    return parseUserMoneyInput(taxaInput) ?? null;
  }, [tipoEntrega, taxaInput]);

  const itemsSubtotal = useMemo(() => {
    return sumDecimalStrings(
      cartItems.map((item) => multiplyDecimalString(chickenUnitPrice(item.product.preco, item.product.id, item.com_acompanhamentos), item.quantidade))
    );
  }, [cartItems]);

  const estimatedTotal = useMemo(() => {
    return sumDecimalStrings([itemsSubtotal, deliveryFeeDecimal ?? "0.00"]);
  }, [itemsSubtotal, deliveryFeeDecimal]);

  function adjustItem(product: Product, delta: number) {
    setCart((prev) => {
      const existing = prev[product.id];
      const nextQty = (existing?.quantidade ?? 0) + delta;
      if (nextQty <= 0) {
        const clone = { ...prev };
        delete clone[product.id];
        return clone;
      }
      const initialCut =
        preferredCutByProduct[product.id] ?? getInitialCut(product);
      return {
        ...prev,
        [product.id]: {
          product,
          quantidade: nextQty,
          cut: existing ? existing.cut : initialCut,
          observacoes: existing?.observacoes ?? "",
          com_acompanhamentos: existing?.com_acompanhamentos ?? preferredSidesByProduct[product.id] ?? true,
        },
      };
    });
  }

  function selectCut(product: Product, cut: ChickenCut) {
    setPreferredCutByProduct((prev) => ({ ...prev, [product.id]: cut }));
    setCart((prev) => {
      const existing = prev[product.id];
      if (!existing) {
        return {
          ...prev,
          [product.id]: {
            product,
            quantidade: 1,
            cut,
            observacoes: "",
            com_acompanhamentos: preferredSidesByProduct[product.id] ?? true,
          },
        };
      }
      return {
        ...prev,
        [product.id]: {
          ...existing,
          cut,
        },
      };
    });
  }

  function updateItemObs(productId: string, obs: string) {
    setCart((prev) => {
      const existing = prev[productId];
      if (!existing) {
        return prev;
      }
      return {
        ...prev,
        [productId]: { ...existing, observacoes: obs },
      };
    });
  }

  function toggleSides(productId: string) {
    const selected = cart[productId]?.com_acompanhamentos ?? preferredSidesByProduct[productId] ?? true;
    setPreferredSidesByProduct((prev) => ({ ...prev, [productId]: !selected }));
    setCart((prev) => {
      const existing = prev[productId];
      if (!existing) return prev;
      return { ...prev, [productId]: { ...existing, com_acompanhamentos: !selected } };
    });
  }

  async function handleQuickCustomer(event: FormEvent) {
    event.preventDefault();
    if (!newCustomerName.trim()) {
      return;
    }
    setCreatingCustomer(true);
    try {
      const created = await api.customers.create({
        nome: newCustomerName.trim(),
        telefone: newCustomerPhone.trim() || null,
      });
      setCustomers((prev) => [created, ...prev]);
      setClienteId(created.id);
      setClienteNome(created.nome);
      setClienteTelefone(created.telefone ?? "");
      setNewCustomerName("");
      setNewCustomerPhone("");
      setNewCustomerOpen(false);
      showToast(`Cliente ${created.nome} cadastrado.`, "success");
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : "Erro ao cadastrar cliente.",
        "error"
      );
    } finally {
      setCreatingCustomer(false);
    }
  }

  function handleSelectExistingCustomer(id: string) {
    setClienteId(id);
    if (!id) {
      return;
    }
    const found = customers.find((c) => c.id === id);
    if (found) {
      setClienteNome(found.nome);
      setClienteTelefone(found.telefone ?? "");
    }
  }

  async function submitOrder() {
    setSubmitError(null);

    if (!clienteNome.trim()) {
      setSubmitError("Informe obrigatoriamente o nome do cliente para criar o pedido.");
      return;
    }

    if (tipoEntrega === "delivery" && !clienteTelefone.trim()) {
      setSubmitError("Informe obrigatoriamente o telefone do cliente para pedidos delivery.");
      return;
    }

    if (tipoEntrega === "delivery" && !enderecoEntrega.trim()) {
      setSubmitError("Informe obrigatoriamente o endereço de entrega para delivery.");
      return;
    }

    if (cartItems.length === 0) {
      setSubmitError("Adicione pelo menos um item para registrar o pedido.");
      return;
    }

    const missingChickenCut = cartItems.find(
      (item) => getProductCutRule(item.product) === "mandatory" && !item.cut
    );
    if (missingChickenCut) {
      setSubmitError(
        `Selecione obrigatoriamente se o frango é Inteiro ou Cortado no item "${missingChickenCut.product.nome}".`
      );
      return;
    }

    if (deliveryFeeDecimal === null) {
      setSubmitError("Informe uma taxa de entrega válida (ex.: 5,00).");
      return;
    }

    let scheduledIso: string | null = null;
    if (horarioInput.trim()) {
      scheduledIso = buildTodaySaoPauloISO(horarioInput);
      if (!scheduledIso) {
        setSubmitError("Horário agendado inválido.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await api.orders.create({
        cliente_id: clienteId || null,
        cliente_nome: clienteNome.trim(),
        cliente_telefone: clienteTelefone.trim() || null,
        origem,
        tipo_entrega: tipoEntrega,
        endereco_entrega:
          tipoEntrega === "delivery" ? enderecoEntrega.trim() || null : null,
        horario_agendado: scheduledIso,
        taxa_entrega: deliveryFeeDecimal,
        observacoes: observacoes.trim() || null,
        itens: cartItems.map((item) => ({
          produto_id: item.product.id,
          quantidade: item.quantidade,
          observacoes: buildChickenObservation(
            hasCutSelector(item.product),
            item.cut,
            item.observacoes
          ),
          ...(hasChickenSides(item.product.id) ? { com_acompanhamentos: item.com_acompanhamentos } : {}),
        })),
        confirmar: true,
      });
      showToast(
        `Pedido #${created.numero} confirmado e estoque reservado!`,
        "success"
      );
      navigate(`/pedidos/${created.id}`);
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Não foi possível criar o pedido.";
      setSubmitError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Voltar"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">Novo Pedido</h1>
          <p className="text-sm text-stone-600">
            O frango é reservado imediatamente ao finalizar o pedido; você poderá editar depois se precisar.
          </p>
        </div>
      </div>

      {loadError ? (
        <ErrorBanner message={loadError} onRetry={() => void loadFormData()} />
      ) : null}

      {submitError ? <ErrorBanner message={submitError} /> : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Coluna Esquerda: Dados + Itens */}
        <div className="space-y-6 lg:col-span-8">
          {/* Dados do Pedido */}
          <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-bold text-stone-900">1. Dados do Atendimento</h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-stone-800">
                  Origem do pedido
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: "presencial", label: "Balcão" },
                      { value: "whatsapp", label: "WhatsApp" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setOrigem(opt.value)}
                      className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                        origem === opt.value
                          ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                          : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-stone-800">
                  Tipo de entrega
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: "retirada", label: "Retirada" },
                      { value: "delivery", label: "Delivery" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setTipoEntrega(opt.value);
                        if (opt.value === "retirada") {
                          setTaxaInput("0,00");
                        }
                      }}
                      className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold transition ${
                        tipoEntrega === opt.value
                          ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                          : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Cliente obrigatório */}
            <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="cliente-nome" className="text-sm font-bold text-stone-900">
                  Dados do Cliente *
                </label>
                <button
                  type="button"
                  onClick={() => setNewCustomerOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#C8281E] hover:underline"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Novo cliente rápido
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cliente-nome"
                    className="mb-1 block text-xs font-semibold text-stone-700"
                  >
                    Nome do cliente *
                  </label>
                  <input
                    id="cliente-nome"
                    type="text"
                    required
                    value={clienteNome}
                    onChange={(e) => setClienteNome(e.target.value)}
                    placeholder="Digite o nome do cliente..."
                    className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3.5 text-sm outline-none focus:border-[#C8281E]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cliente-telefone"
                    className="mb-1 block text-xs font-semibold text-stone-700"
                  >
                    Telefone {tipoEntrega === "delivery" ? "(obrigatório p/ delivery) *" : "(opcional)"}
                  </label>
                  <input
                    id="cliente-telefone"
                    type="tel"
                    required={tipoEntrega === "delivery"}
                    value={clienteTelefone}
                    onChange={(e) => setClienteTelefone(e.target.value)}
                    placeholder="(22) 99999-9999"
                    className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3.5 text-sm outline-none focus:border-[#C8281E]"
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={customerFilter}
                  onChange={(e) => setCustomerFilter(e.target.value)}
                  placeholder="Buscar cliente já cadastrado..."
                  className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 text-xs outline-none focus:border-[#C8281E]"
                />
                <select
                  id="cliente-select"
                  aria-label="Selecionar cliente cadastrado"
                  value={clienteId}
                  onChange={(e) => handleSelectExistingCustomer(e.target.value)}
                  className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 text-xs outline-none focus:border-[#C8281E]"
                >
                  <option value="">Ou escolha um cliente cadastrado ({filteredCustomers.length})</option>
                  {filteredCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                      {c.telefone ? ` (${c.telefone})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {tipoEntrega === "delivery" ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="endereco-entrega"
                    className="mb-1.5 block text-sm font-semibold text-stone-800"
                  >
                    Endereço de entrega *
                  </label>
                  <input
                    id="endereco-entrega"
                    type="text"
                    value={enderecoEntrega}
                    onChange={(e) => setEnderecoEntrega(e.target.value)}
                    placeholder="Rua, número, bairro e referência"
                    className="min-h-11 w-full rounded-xl border border-stone-300 px-3.5 text-sm outline-none focus:border-[#C8281E]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="taxa-entrega"
                    className="mb-1.5 block text-sm font-semibold text-stone-800"
                  >
                    Taxa de entrega (R$)
                  </label>
                  <input
                    id="taxa-entrega"
                    type="text"
                    inputMode="decimal"
                    value={taxaInput}
                    onChange={(e) => setTaxaInput(e.target.value)}
                    placeholder="0,00"
                    className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 px-3.5 text-sm outline-none focus:border-[#C8281E]"
                  />
                </div>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="horario-agendado"
                  className="mb-1.5 block text-sm font-semibold text-stone-800"
                >
                  Agendamento para hoje (opcional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="horario-agendado"
                    type="time"
                    value={horarioInput}
                    onChange={(e) => setHorarioInput(e.target.value)}
                    className="tabular-nums min-h-11 flex-1 rounded-xl border border-stone-300 px-3.5 text-sm outline-none focus:border-[#C8281E]"
                  />
                  {horarioInput ? (
                    <button
                      type="button"
                      onClick={() => setHorarioInput("")}
                      className="min-h-11 rounded-xl border border-stone-300 px-3 text-xs font-semibold text-stone-600 hover:bg-stone-50"
                    >
                      Limpar
                    </button>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-stone-500">
                  Deixe vazio para pedido imediato. Delivery agendado prepara 30 min antes.
                </p>
              </div>

              <div>
                <label
                  htmlFor="obs-pedido"
                  className="mb-1.5 block text-sm font-semibold text-stone-800"
                >
                  Observações gerais
                </label>
                <input
                  id="obs-pedido"
                  type="text"
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Ex.: troco para R$ 100, campainha..."
                  className="min-h-11 w-full rounded-xl border border-stone-300 px-3.5 text-sm outline-none focus:border-[#C8281E]"
                />
              </div>
            </div>
          </section>

          {/* Seleção de Produtos */}
          <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-stone-900">2. Itens do Cardápio</h2>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Buscar produto..."
                  className="min-h-10 w-full rounded-xl border border-stone-300 pr-3 pl-9 text-sm outline-none focus:border-[#C8281E]"
                />
              </div>
            </div>

            {loading ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((s) => (
                  <div key={s} className="h-20 animate-pulse rounded-xl bg-stone-100" />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-600">
                Nenhum produto ativo encontrado. Cadastre produtos na aba Cardápio.
              </p>
            ) : (
              <div className="space-y-2.5">
                {filteredProducts.map((product) => {
                  const stock = stockByProduct.get(product.id);
                  const currentItem = cart[product.id];
                  const qty = currentItem?.quantidade ?? 0;
                  const cutRule = getProductCutRule(product);
                  const showCutSelector = cutRule !== "none";
                  const activeCut = currentItem
                    ? currentItem.cut
                    : preferredCutByProduct[product.id] ?? getInitialCut(product);
                  const withSides = currentItem?.com_acompanhamentos ?? preferredSidesByProduct[product.id] ?? true;
                  const missingMandatoryCut =
                    qty > 0 && cutRule === "mandatory" && !activeCut;

                  return (
                    <div
                      key={product.id}
                      className={`rounded-2xl border p-3.5 transition ${
                        missingMandatoryCut
                          ? "border-amber-400 bg-amber-50/50"
                          : qty > 0
                            ? "border-[#C8281E]/50 bg-[#FFF5EC]"
                            : "border-stone-200 bg-white"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-stone-900">{product.nome}</p>
                            <span className="tabular-nums text-sm font-extrabold text-[#C8281E]">
                              {formatBRL(chickenUnitPrice(product.preco, product.id, withSides))}
                            </span>
                            {hasChickenSides(product.id) ? (
                              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-stone-700">
                                <input type="checkbox" checked={withSides} onChange={() => toggleSides(product.id)} className="h-4 w-4 accent-[#C8281E]" />
                                + Batata + Farofa
                              </label>
                            ) : null}
                          </div>
                          {product.descricao ? (
                            <p className="text-xs text-stone-500">{product.descricao}</p>
                          ) : null}
                          <p className="mt-1 text-xs font-medium text-stone-600">
                            {product.tipo_estoque === "sem_controle"
                              ? "Sem controle de estoque"
                              : stock
                                ? `Disponível sem reserva: ${stock.sem_reserva} (${stock.local})`
                                : "Saldo ainda não lançado (0 disponível)"}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => adjustItem(product, -1)}
                            disabled={qty === 0}
                            aria-label={`Diminuir ${product.nome}`}
                            className="flex h-11 w-11 items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="tabular-nums w-8 text-center text-base font-extrabold text-stone-900">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustItem(product, 1)}
                            aria-label={`Adicionar ${product.nome}`}
                            className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] text-white hover:brightness-105"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Seletor retangular Inteiro / Cortado (apenas Frango e Linguiça) */}
                      {showCutSelector ? (
                        <div className="mt-3 border-t border-stone-200/80 pt-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="text-xs font-semibold text-stone-700">
                                {cutRule === "mandatory"
                                  ? "Corte do frango (obrigatório) *:"
                                  : "Preparo da linguiça (padrão inteira):"}
                              </span>
                              {missingMandatoryCut ? (
                                <p className="text-[11px] font-bold text-amber-800">
                                  Marque se o frango é Inteiro ou Cortado
                                </p>
                              ) : null}
                            </div>
                            <div className="grid min-w-52 grid-cols-2 gap-2">
                              {(["Inteiro", "Cortado"] as const).map((cutOption) => {
                                const selected = activeCut === cutOption;
                                return (
                                  <button
                                    key={cutOption}
                                    type="button"
                                    onClick={() => selectCut(product, cutOption)}
                                    className={`min-h-10 rounded-xl border px-3 py-1.5 text-xs font-bold transition sm:text-sm ${
                                      selected
                                        ? "border-[#C8281E] bg-[#FFF3E6] text-[#C8281E]"
                                        : missingMandatoryCut
                                          ? "border-amber-400 bg-white text-stone-800 hover:bg-amber-50"
                                          : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                                    }`}
                                  >
                                    {cutOption}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {qty > 0 ? (
                        <input
                          type="text"
                          value={currentItem.observacoes}
                          onChange={(e) => updateItemObs(product.id, e.target.value)}
                          placeholder={
                            showCutSelector
                              ? "Observação adicional do item (ex.: bem passado, sem farofa)..."
                              : "Observação do item (opcional)..."
                          }
                          className="mt-2.5 min-h-10 w-full rounded-xl border border-stone-300 bg-white px-3 text-xs outline-none focus:border-[#C8281E]"
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Coluna Direita: Resumo */}
        <aside className="lg:col-span-4">
          <div className="sticky top-6 space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-bold text-stone-900">Resumo do Pedido</h2>

            {cartItems.length === 0 ? (
              <p className="rounded-xl bg-stone-50 p-3 text-sm text-stone-500">
                Selecione ao menos 1 item para finalizar o pedido.
              </p>
            ) : (
              <ul className="divide-y divide-stone-100 text-sm">
                {cartItems.map((item) => {
                  const rule = getProductCutRule(item.product);
                  const fullObs = buildChickenObservation(
                    rule !== "none",
                    item.cut,
                    item.observacoes
                  );
                  const showSidesBadge = hasChickenSides(item.product.id);
                  return (
                    <li
                      key={item.product.id}
                      className="flex items-start justify-between gap-2 py-2"
                    >
                      <div>
                        <p className="font-semibold text-stone-900">
                          {item.quantidade}x {item.product.nome}
                        </p>
                        {showSidesBadge ? (
                          <p className="text-xs font-semibold text-stone-600">
                            {item.com_acompanhamentos
                              ? "Com batata e farofa"
                              : "Sem batata e farofa (- R$ 6,90)"}
                          </p>
                        ) : null}
                        {fullObs ? (
                          <p className="text-xs font-medium text-[#C8281E]">{fullObs}</p>
                        ) : rule === "mandatory" ? (
                          <p className="text-xs font-bold text-amber-700">
                            Escolha Inteiro ou Cortado *
                          </p>
                        ) : null}
                      </div>
                      <span className="tabular-nums font-bold text-stone-800">
                        {formatBRL(multiplyDecimalString(chickenUnitPrice(item.product.preco, item.product.id, item.com_acompanhamentos), item.quantidade))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="space-y-1.5 border-t border-stone-200 pt-3 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal itens</span>
                <span className="tabular-nums font-semibold">{formatBRL(itemsSubtotal)}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Taxa de entrega</span>
                <span className="tabular-nums font-semibold">
                  {deliveryFeeDecimal ? formatBRL(deliveryFeeDecimal) : "Inválida"}
                </span>
              </div>
              <div className="flex justify-between pt-1 text-base font-extrabold text-stone-900">
                <span>Total do pedido</span>
                <span className="tabular-nums text-[#C8281E]">{formatBRL(estimatedTotal)}</span>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitOrder()}
                className="flex min-h-12 w-full items-center justify-center rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
              >
                {submitting ? "Reservando pedido..." : "Confirmar e Reservar Pedido"}
              </button>
              <p className="text-center text-xs text-stone-500">
                Reserva o estoque na hora. Você pode editar itens ou dados depois.
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Modal Cadastro Rápido de Cliente */}
      <Modal
        open={newCustomerOpen}
        onClose={() => setNewCustomerOpen(false)}
        title="Cadastro Rápido de Cliente"
      >
        <form onSubmit={handleQuickCustomer} className="space-y-4">
          <div>
            <label htmlFor="quick-name" className="mb-1.5 block text-sm font-semibold text-stone-800">
              Nome *
            </label>
            <input
              id="quick-name"
              type="text"
              required
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              placeholder="Nome do cliente"
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3.5 text-sm outline-none focus:border-[#C8281E]"
            />
          </div>
          <div>
            <label htmlFor="quick-phone" className="mb-1.5 block text-sm font-semibold text-stone-800">
              Telefone (opcional)
            </label>
            <input
              id="quick-phone"
              type="tel"
              value={newCustomerPhone}
              onChange={(e) => setNewCustomerPhone(e.target.value)}
              placeholder="(11) 99999-9999"
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3.5 text-sm outline-none focus:border-[#C8281E]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewCustomerOpen(false)}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-stone-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={creatingCustomer}
              className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white"
            >
              {creatingCustomer ? "Salvando..." : "Cadastrar"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
