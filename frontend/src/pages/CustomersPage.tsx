import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Edit3, Phone, Plus, Search, Users } from "lucide-react";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorBanner } from "../components/States";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import { formatDateTimeBR } from "../lib/datetime";
import type { Customer } from "../types/api";

export function CustomersPage() {
  const { showToast } = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [saving, setSaving] = useState(false);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.customers.list(200);
      setCustomers(data);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erro ao carregar clientes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return customers;
    }
    return customers.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) ||
        (c.telefone ?? "").toLowerCase().includes(q)
    );
  }, [customers, search]);

  function openCreate() {
    setEditing(null);
    setNome("");
    setTelefone("");
    setModalOpen(true);
  }

  function openEdit(customer: Customer) {
    setEditing(customer);
    setNome(customer.nome);
    setTelefone(customer.telefone ?? "");
    setModalOpen(true);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!nome.trim()) {
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.customers.update(editing.id, {
          nome: nome.trim(),
          telefone: telefone.trim() || null,
        });
        showToast("Cliente atualizado.", "success");
      } else {
        await api.customers.create({
          nome: nome.trim(),
          telefone: telefone.trim() || null,
        });
        showToast("Cliente cadastrado.", "success");
      }
      setModalOpen(false);
      await loadCustomers();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Erro ao salvar cliente.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">Clientes</h1>
          <p className="text-sm text-stone-600">
            Cadastro simples para agilizar pedidos recorrentes.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-4 py-2 text-sm font-bold text-white shadow-xs hover:brightness-105"
        >
          <Plus className="h-4 w-4" />
          Novo Cliente
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome ou telefone..."
          className="min-h-11 w-full rounded-xl border border-stone-300 bg-white pr-3.5 pl-10 text-sm outline-none focus:border-[#C8281E]"
        />
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void loadCustomers()} /> : null}

      {loading ? (
        <div className="h-40 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Nenhum cliente encontrado"
          description="Você pode cadastrar clientes agora ou rapidamente na criação de um pedido."
          icon={<Users className="h-8 w-8" />}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((customer) => (
            <div
              key={customer.id}
              className="flex items-start justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
            >
              <div className="min-w-0 space-y-1">
                <p className="truncate font-extrabold text-stone-900">{customer.nome}</p>
                <p className="flex items-center gap-1.5 text-sm text-stone-600">
                  <Phone className="h-3.5 w-3.5 text-stone-400" />
                  {customer.telefone || "Sem telefone"}
                </p>
                <p className="tabular-nums text-[11px] text-stone-400">
                  Desde {formatDateTimeBR(customer.criado_em)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openEdit(customer)}
                aria-label={`Editar ${customer.nome}`}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-300 text-stone-700 hover:bg-stone-50"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Editar Cliente" : "Novo Cliente"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="cli-nome" className="mb-1 block text-xs font-semibold text-stone-700">
              Nome *
            </label>
            <input
              id="cli-nome"
              type="text"
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="cli-tel" className="mb-1 block text-xs font-semibold text-stone-700">
              Telefone (opcional)
            </label>
            <input
              id="cli-tel"
              type="tel"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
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
