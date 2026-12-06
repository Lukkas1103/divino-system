import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Edit3, Plus, Search, UtensilsCrossed } from "lucide-react";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorBanner } from "../components/States";
import { getStockTypeLabel } from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import { formatBankMoneyInput, formatBRL, formatInputBRL, parseUserMoneyInput } from "../lib/money";
import type { Product, StockType } from "../types/api";

export function ProductsPage() {
  const { showToast } = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("active");
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [preco, setPreco] = useState("");
  const [tipoEstoque, setTipoEstoque] = useState<StockType>("frango");
  const [ativo, setAtivo] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.products.list();
      setProducts(data);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erro ao carregar cardápio.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (filterStatus === "active" && !p.ativo) {
        return false;
      }
      if (filterStatus === "inactive" && p.ativo) {
        return false;
      }
      if (q && !p.nome.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [products, filterStatus, search]);

  function openCreate() {
    setEditing(null);
    setNome("");
    setDescricao("");
    setPreco("0,00");
    setTipoEstoque("frango");
    setAtivo(true);
    setModalOpen(true);
  }

  function openEdit(product: Product) {
    setEditing(product);
    setNome(product.nome);
    setDescricao(product.descricao ?? "");
    setPreco(formatInputBRL(product.preco));
    setTipoEstoque(product.tipo_estoque);
    setAtivo(product.ativo);
    setModalOpen(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    const decimalPrice = parseUserMoneyInput(preco);
    if (!nome.trim() || !decimalPrice) {
      showToast("Informe nome e preço válido (ex.: 45,00).", "error");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.products.update(editing.id, {
          nome: nome.trim(),
          descricao: descricao.trim() || null,
          preco: decimalPrice,
          tipo_estoque: tipoEstoque,
          ativo,
        });
        showToast("Produto atualizado.", "success");
      } else {
        await api.products.create({
          nome: nome.trim(),
          descricao: descricao.trim() || null,
          preco: decimalPrice,
          tipo_estoque: tipoEstoque,
          ativo,
        });
        showToast("Produto cadastrado.", "success");
      }
      setModalOpen(false);
      await loadProducts();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Erro ao salvar produto.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(product: Product) {
    try {
      await api.products.update(product.id, { ativo: !product.ativo });
      showToast(
        product.ativo ? `${product.nome} desativado.` : `${product.nome} ativado.`,
        "info"
      );
      await loadProducts();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Erro ao alterar status.", "error");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            Cardápio e Preços
          </h1>
          <p className="text-sm text-stone-600">
            Cadastre produtos, ajuste preços e ative ou desative itens sem perder histórico.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 py-2 text-sm font-bold text-white shadow-xs hover:brightness-105"
        >
          <Plus className="h-4 w-4" />
          Novo Produto
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar no cardápio..."
            className="min-h-11 w-full rounded-xl border border-stone-300 bg-white pr-3.5 pl-10 text-sm outline-none focus:border-[#C8281E]"
          />
        </div>
        <div className="flex gap-1.5">
          {(
            [
              { value: "all", label: "Todos" },
              { value: "active", label: "Ativos" },
              { value: "inactive", label: "Inativos" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setFilterStatus(tab.value)}
              className={`min-h-10 rounded-full border px-4 text-xs font-bold ${
                filterStatus === tab.value
                  ? "border-[#C8281E] bg-gradient-to-r from-[#C8281E] to-[#EA580C] text-white"
                  : "border-stone-300 bg-white text-stone-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadProducts()} /> : null}

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Nenhum produto no cardápio"
          description="Cadastre o frango assado e os acompanhamentos da loja para iniciar os pedidos."
          icon={<UtensilsCrossed className="h-8 w-8" />}
          action={
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 text-sm font-bold text-white"
            >
              <Plus className="h-4 w-4" />
              Cadastrar produto
            </button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((product) => (
            <div
              key={product.id}
              className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 shadow-xs ${
                product.ativo
                  ? "border-stone-200 bg-white"
                  : "border-stone-200 bg-stone-100/80 opacity-80"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-extrabold text-stone-900">{product.nome}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      product.ativo
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-stone-300 text-stone-700"
                    }`}
                  >
                    {product.ativo ? "Ativo" : "Inativo"}
                  </span>
                </div>
                <p className="tabular-nums text-xl font-extrabold text-[#C8281E]">
                  {formatBRL(product.preco)}
                </p>
                <p className="text-xs font-semibold text-stone-500">
                  Estoque: {getStockTypeLabel(product.tipo_estoque)}
                </p>
                {product.descricao ? (
                  <p className="text-sm text-stone-600">{product.descricao}</p>
                ) : null}
              </div>

              <div className="flex gap-2 border-t border-stone-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEdit(product)}
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-stone-800 hover:bg-stone-50"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => void toggleActive(product)}
                  className={`min-h-10 flex-1 rounded-xl px-3 text-xs font-bold ${
                    product.ativo
                      ? "border border-stone-300 bg-stone-50 text-stone-700 hover:bg-stone-200"
                      : "bg-emerald-700 text-white hover:bg-emerald-800"
                  }`}
                >
                  {product.ativo ? "Desativar" : "Ativar"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Editar: ${editing.nome}` : "Novo Produto"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="prod-nome" className="mb-1 block text-xs font-semibold text-stone-700">
              Nome *
            </label>
            <input
              id="prod-nome"
              type="text"
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Frango Assado Tradicional"
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prod-preco" className="mb-1 block text-xs font-semibold text-stone-700">
                Preço (R$) *
              </label>
              <input
                id="prod-preco"
                type="text"
                inputMode="numeric"
                required
                value={preco}
                onChange={(e) => setPreco(formatBankMoneyInput(e.target.value))}
                placeholder="0,00"
                className="tabular-nums min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prod-tipo" className="mb-1 block text-xs font-semibold text-stone-700">
                Controle de estoque
              </label>
              <select
                id="prod-tipo"
                value={tipoEstoque}
                onChange={(e) => setTipoEstoque(e.target.value as StockType)}
                className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"
              >
                <option value="frango">Frango (congelado / frangueira)</option>
                <option value="geral">Geral (controlado)</option>
                <option value="sem_controle">Sem controle</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="prod-desc" className="mb-1 block text-xs font-semibold text-stone-700">
              Descrição (opcional)
            </label>
            <input
              id="prod-desc"
              type="text"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Detalhes do item..."
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-stone-800">
            <input
              type="checkbox"
              checked={ativo}
              onChange={(e) => setAtivo(e.target.checked)}
              className="h-4 w-4 accent-[#C8281E]"
            />
            Produto ativo no cardápio
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-5 text-sm font-bold text-white"
            >
              {saving ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
