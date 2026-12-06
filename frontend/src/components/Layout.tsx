import { useCallback, useEffect, useState, type ReactNode } from "react";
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
import { api } from "../lib/api";
import { onOrdersUpdated } from "../lib/events";
import type { DashboardBadges } from "../types/api";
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
  "/pedidos": "Pedidos e Caixa",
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
  const [badges, setBadges] = useState<DashboardBadges>({ fila: 0, pendencias_pagamento: 0 });

  const loadBadges = useCallback(async () => {
    try {
      const dash = await api.dashboard();
      if (dash.badges) {
        setBadges(dash.badges);
      }
    } catch {
      // Silencioso em background
    }
  }, []);

  useEffect(() => {
    void loadBadges();
    const timer = window.setInterval(() => {
      void loadBadges();
    }, 25000);
    const unsubscribe = onOrdersUpdated(() => {
      void loadBadges();
    });
    return () => {
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [loadBadges]);

  function getBadgeCount(to: string): number {
    if (to === "/fila") {
      return badges.fila;
    }
    if (to === "/pedidos") {
      return badges.pendencias_pagamento;
    }
    return 0;
  }

  const pageTitle = location.pathname.startsWith("/pedidos/")
    ? location.pathname === "/pedidos/novo"
      ? "Novo Pedido"
      : "Detalhes do Pedido"
    : PAGE_TITLES[location.pathname] ?? "Divino Frango";

  return (
    <div className="min-h-dvh bg-[#EDEBE8] text-[#23120B] lg:flex">
      {/* Sidebar Desktop / Tablet Paisagem — Identidade Divino Frango */}
      <aside className="df-sidebar hidden text-white shadow-xl lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-68 lg:shrink-0 lg:flex-col lg:border-r lg:border-[#530A07]">
        {/* Marca */}
        <div className="relative overflow-hidden border-b border-white/15 px-5 py-5">
          <div className="pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full bg-[#F5B82E]/20 blur-2xl" />
          <div className="relative flex items-center gap-3.5">
            <div className="h-13 w-13 shrink-0 overflow-hidden rounded-2xl border-2 border-[#F5B82E] bg-white p-0.5 shadow-md">
              <img
                src="/logo-divino-frango.jpg"
                alt="Logo Divino Frango"
                className="h-full w-full rounded-xl object-cover"
              />
            </div>
            <div className="min-w-0">
              <p className="font-brand truncate text-lg font-extrabold tracking-tight text-white">
                Divino Frango
              </p>
              <p className="truncate text-[11px] font-semibold text-[#FDE68A]">
                Sabor que impressiona!
              </p>
            </div>
          </div>
        </div>

        {/* CTA Novo Pedido em Amarelo Dourado de destaque */}
        <div className="p-4">
          <button
            type="button"
            onClick={() => navigate("/pedidos/novo")}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#F5B82E] px-4 py-3 text-sm font-extrabold text-[#23120B] shadow-lg shadow-black/20 transition hover:bg-[#FACC15] active:scale-[0.985]"
          >
            <Plus className="h-5 w-5 stroke-[2.5]" />
            Novo Pedido
          </button>
        </div>

        {/* Navegação principal */}
        <nav aria-label="Menu principal" className="flex-1 space-y-1.5 px-3.5">
          {[...PRIMARY_NAV, ...SECONDARY_NAV].map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? false}
                className={({ isActive }) =>
                  `group flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                    isActive
                      ? "bg-white text-[#B41E17] shadow-md shadow-black/15"
                      : "text-white/85 hover:bg-white/10 hover:text-white"
                  }`
                }
              >
                {({ isActive }) => {
                  const badgeCount = getBadgeCount(item.to);
                  return (
                    <>
                      <Icon
                        className={`h-5 w-5 shrink-0 transition ${
                          isActive ? "text-[#EA580C]" : "text-[#FDE68A]/85 group-hover:text-[#F5B82E]"
                        }`}
                      />
                      <span className="flex-1">
                        {item.label === "Fila" ? "Fila de Preparação" : item.label}
                      </span>
                      {badgeCount > 0 ? (
                        <span
                          className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                            isActive
                              ? "bg-[#C8281E] text-white"
                              : "bg-[#F5B82E] text-[#23120B]"
                          }`}
                        >
                          {badgeCount}
                        </span>
                      ) : null}
                    </>
                  );
                }}
              </NavLink>
            );
          })}
        </nav>

        {/* Status e Logout */}
        <div className="border-t border-white/15 p-3.5">
          <div className="mb-2 flex items-center gap-2 rounded-xl bg-black/20 px-3 py-2 text-xs font-semibold text-white/90">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                isOnline
                  ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                  : "bg-amber-300"
              }`}
            />
            {isOnline ? "Sistema conectado" : "Sem internet"}
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white/80 transition hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-5 w-5 shrink-0 text-[#FDE68A]/80" />
            Sair da conta
          </button>
        </div>
      </aside>

      {/* Conteúdo Principal */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#EDEBE8]">
        {/* Topo Mobile / Tablet Retrato */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b-2 border-[#F5B82E] bg-gradient-to-r from-[#B41E17] via-[#C8281E] to-[#D9480F] px-4 py-3 text-white shadow-md lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border-2 border-[#F5B82E] bg-white p-0.5 shadow-sm">
              <img
                src="/logo-divino-frango.jpg"
                alt="Logo Divino Frango"
                className="h-full w-full rounded-lg object-cover"
              />
            </div>
            <div className="min-w-0">
              <p className="font-brand truncate text-base font-extrabold leading-tight text-white">
                {pageTitle}
              </p>
              <p className="text-[11px] font-semibold text-[#FDE68A]">Divino Frango · Cabo Frio</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/pedidos/novo")}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#F5B82E] px-3.5 py-2 text-xs font-extrabold text-[#23120B] shadow-sm active:scale-95"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Novo Pedido
          </button>
        </header>

        {!isOnline ? (
          <div
            role="status"
            className="flex items-center gap-2.5 border-b border-rose-300 bg-[#B41E17] px-4 py-2.5 text-xs font-semibold text-white sm:text-sm"
          >
            <WifiOff className="h-4 w-4 shrink-0 text-[#F5B82E]" />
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
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#F4DFD1] bg-white/95 px-1 pt-1 shadow-[0_-4px_20px_rgba(35,18,11,0.08)] backdrop-blur-md lg:hidden"
      >
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const badgeCount = getBadgeCount(item.to);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMoreOpen(false)}
              className={({ isActive }) =>
                `relative flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-bold transition ${
                  isActive
                    ? "bg-[#FFF3E6] text-[#C8281E]"
                    : "text-stone-500 hover:text-stone-800"
                }`
              }
            >
              <span className="relative">
                <Icon className="h-5 w-5" />
                {badgeCount > 0 ? (
                  <span className="tabular-nums absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C8281E] px-1 text-[10px] font-extrabold text-white">
                    {badgeCount}
                  </span>
                ) : null}
              </span>
              <span>{item.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-bold transition ${
            moreOpen ||
            location.pathname === "/produtos" ||
            location.pathname === "/clientes"
              ? "bg-[#FFF3E6] text-[#C8281E]"
              : "text-stone-500 hover:text-stone-800"
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>Mais</span>
        </button>
      </nav>

      {/* Menu "Mais" Mobile / Tablet */}
      {moreOpen ? (
        <div
          className="fixed inset-0 z-40 flex items-end bg-[#23120B]/50 backdrop-blur-[2px] lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setMoreOpen(false);
            }
          }}
        >
          <div className="safe-bottom w-full rounded-t-3xl border-t-4 border-[#F5B82E] bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src="/logo-divino-frango.jpg"
                  alt="Logo Divino Frango"
                  className="h-9 w-9 rounded-xl border border-[#F5B82E] object-cover"
                />
                <p className="font-brand text-base font-extrabold text-[#23120B]">
                  Divino Frango
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Fechar menu"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-orange-50 hover:text-[#C8281E]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2">
              {SECONDARY_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMoreOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-12 items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold ${
                        isActive
                          ? "bg-[#FFF3E6] text-[#C8281E]"
                          : "bg-stone-50 text-stone-800 hover:bg-orange-50/60"
                      }`
                    }
                  >
                    <Icon className="h-5 w-5 text-[#EA580C]" />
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
                className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm font-bold text-[#B41E17]"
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
