import { useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Boxes,
  ClipboardList,
  Flame,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Users,
  UtensilsCrossed,
  WifiOff,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { PrepAlarmMonitor } from "./PrepAlarmMonitor";

const PRIMARY_NAV: Array<{
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}> = [
  { to: "/", label: "Painel", icon: LayoutDashboard, end: true },
  { to: "/fila", label: "Fila", icon: Flame, end: false },
  { to: "/pedidos", label: "Pedidos", icon: ClipboardList, end: false },
  { to: "/estoque", label: "Estoque", icon: Boxes, end: false },
];

const SECONDARY_NAV: Array<{
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}> = [
  { to: "/produtos", label: "Cardápio", icon: UtensilsCrossed },
  { to: "/clientes", label: "Clientes", icon: Users },
];

const PAGE_TITLES: Record<string, string> = {
  "/": "Painel Operacional",
  "/fila": "Fila de Preparação",
  "/pedidos": "Pedidos",
  "/pedidos/novo": "Novo Pedido",
  "/estoque": "Estoque",
  "/produtos": "Cardápio e Preços",
  "/clientes": "Clientes",
};

export function Layout({ children }: { children: ReactNode }) {
  const { isOnline, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);

  const pageTitle = location.pathname.startsWith("/pedidos/")
    ? location.pathname === "/pedidos/novo"
      ? "Novo Pedido"
      : "Detalhes do Pedido"
    : PAGE_TITLES[location.pathname] ?? "Frangueira";

  return (
    <div className="min-h-dvh bg-[#FAF7F2] text-stone-900 lg:flex">
      {/* Sidebar Desktop / Tablet Paisagem */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-stone-200 lg:bg-white">
        <div className="flex items-center gap-3 border-b border-stone-200 px-5 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#9A3412] text-amber-100 shadow-sm">
            <Flame className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-extrabold tracking-tight text-stone-900">Frangueira</p>
            <p className="text-xs font-medium text-stone-500">Operação da loja</p>
          </div>
        </div>

        <div className="p-4">
          <button
            type="button"
            onClick={() => navigate("/pedidos/novo")}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#9A3412] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#7C2D12] active:scale-[0.99]"
          >
            <Plus className="h-5 w-5" />
            Novo Pedido
          </button>
        </div>

        <nav aria-label="Menu principal" className="flex-1 space-y-1 px-3">
          {[...PRIMARY_NAV, ...SECONDARY_NAV].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? false}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                    isActive
                      ? "bg-orange-50 text-[#9A3412]"
                      : "text-stone-700 hover:bg-stone-100 hover:text-stone-950"
                  }`
                }
              >
                <Icon className="h-5 w-5 shrink-0" />
                {item.label === "Fila" ? "Fila de Preparação" : item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-stone-200 p-3">
          <div className="mb-2 flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-stone-500">
            <span
              className={`h-2 w-2 rounded-full ${isOnline ? "bg-emerald-500" : "bg-rose-500"}`}
            />
            {isOnline ? "Conectado ao servidor" : "Sem internet"}
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-rose-50 hover:text-rose-800"
          >
            <LogOut className="h-5 w-5 shrink-0" />
            Sair da conta
          </button>
        </div>
      </aside>

      {/* Conteúdo Principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topo Mobile / Tablet Retrato */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-4 py-3 backdrop-blur-sm lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#9A3412] text-amber-100">
              <Flame className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-stone-900">{pageTitle}</p>
              <p className="text-[11px] font-medium text-stone-500">Frangueira</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/pedidos/novo")}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#9A3412] px-3.5 py-2 text-xs font-bold text-white shadow-sm active:bg-[#7C2D12]"
          >
            <Plus className="h-4 w-4" />
            Novo Pedido
          </button>
        </header>

        {!isOnline ? (
          <div
            role="status"
            className="flex items-center gap-2.5 border-b border-rose-300 bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white sm:text-sm"
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              Sem conexão com a internet. Não confirme pedidos nem registre baixas até a conexão voltar; opere manualmente.
            </span>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:py-7">
          <PrepAlarmMonitor />
          {children}
        </main>
      </div>

      {/* Bottom Nav Mobile / Tablet Retrato */}
      <nav
        aria-label="Navegação rápida"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-stone-200 bg-white/95 px-1 pt-1 backdrop-blur-sm lg:hidden"
      >
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMoreOpen(false)}
              className={({ isActive }) =>
                `flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-semibold ${
                  isActive ? "text-[#9A3412]" : "text-stone-600"
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-semibold ${
            moreOpen ||
            location.pathname === "/produtos" ||
            location.pathname === "/clientes"
              ? "text-[#9A3412]"
              : "text-stone-600"
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>Mais</span>
        </button>
      </nav>

      {/* Menu "Mais" Mobile / Tablet */}
      {moreOpen ? (
        <div
          className="fixed inset-0 z-40 flex items-end bg-stone-950/40 lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setMoreOpen(false);
            }
          }}
        >
          <div className="safe-bottom w-full rounded-t-2xl border-t border-stone-200 bg-white p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-bold text-stone-900">Mais opções</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Fechar menu"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1.5">
              {SECONDARY_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMoreOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-12 items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold ${
                        isActive ? "bg-orange-50 text-[#9A3412]" : "bg-stone-50 text-stone-800"
                      }`
                    }
                  >
                    <Icon className="h-5 w-5" />
                    {item.label}
                  </NavLink>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  logout();
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800"
              >
                <LogOut className="h-5 w-5" />
                Sair da conta da loja
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
