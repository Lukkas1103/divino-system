import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Lock, Mail } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";

export function LoginPage() {
  const { isAuthenticated, isLoading, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isLoading && isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError("Informe o e-mail e a senha da loja.");
      return;
    }
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível entrar. Tente novamente."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-gradient-to-br from-[#8E1610] via-[#C8281E] to-[#EA580C] px-4 py-10">
      {/* Detalhes luminosos quentes no fundo */}
      <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-[#F5B82E]/25 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-[#FDE68A]/20 blur-3xl" />

      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border-2 border-[#F5B82E]/70 bg-white shadow-[0_24px_60px_-12px_rgba(35,18,11,0.45)]">
        {/* Faixa superior dourada/laranja */}
        <div className="h-2 w-full bg-gradient-to-r from-[#C8281E] via-[#F5B82E] to-[#EA580C]" />

        <div className="p-6 sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3.5 h-24 w-24 overflow-hidden rounded-full border-4 border-[#F5B82E] bg-white p-1 shadow-lg">
              <img
                src="/logo-divino-frango.jpg"
                alt="Logo Divino Frango"
                className="h-full w-full rounded-full object-cover"
              />
            </div>
            <h1 className="font-brand text-3xl font-extrabold tracking-tight text-[#B41E17]">
              Divino Frango
            </h1>
            <p className="mt-1 inline-flex items-center rounded-full bg-[#FFF3D6] px-3 py-0.5 text-xs font-extrabold text-[#B45309]">
              Sabor que impressiona! · Cabo Frio
            </p>
            <p className="mt-2.5 text-sm text-stone-600">
              Painel operacional para balcão, cozinha e delivery
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-900"
              >
                {error}
              </div>
            ) : null}

            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-sm font-bold text-[#23120B]"
              >
                E-mail da loja
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-[#C8281E]/70" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="loja@divinofrango.com.br"
                  className="min-h-12 w-full rounded-xl border border-[#F0D5C5] bg-[#FFFBF7] pr-4 pl-11 text-base text-[#23120B] outline-none transition focus:border-[#C8281E] focus:bg-white focus:ring-3 focus:ring-[#F5B82E]/35"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-sm font-bold text-[#23120B]"
              >
                Senha
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-[#C8281E]/70" />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-12 w-full rounded-xl border border-[#F0D5C5] bg-[#FFFBF7] pr-4 pl-11 text-base text-[#23120B] outline-none transition focus:border-[#C8281E] focus:bg-white focus:ring-3 focus:ring-[#F5B82E]/35"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="df-btn-primary flex min-h-12 w-full items-center justify-center rounded-xl px-4 py-3 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? "Entrando..." : "Entrar no sistema"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
