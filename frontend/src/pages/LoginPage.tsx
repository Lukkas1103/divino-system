import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Flame, Lock, Mail } from "lucide-react";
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
    <div className="flex min-h-dvh items-center justify-center bg-[#FAF7F2] px-4 py-8">
      <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#9A3412] text-amber-100 shadow-md">
            <Flame className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">Frangueira</h1>
          <p className="mt-1 text-sm text-stone-600">
            Acesso único da loja para tablet, celular e computador
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-900"
            >
              {error}
            </div>
          ) : null}

          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-sm font-semibold text-stone-800">
              E-mail da loja
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-stone-400" />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="loja@frangueira.com.br"
                className="min-h-12 w-full rounded-xl border border-stone-300 bg-white pr-4 pl-11 text-base text-stone-900 outline-none focus:border-[#9A3412] focus:ring-2 focus:ring-[#9A3412]/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1.5 block text-sm font-semibold text-stone-800">
              Senha
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-stone-400" />
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="min-h-12 w-full rounded-xl border border-stone-300 bg-white pr-4 pl-11 text-base text-stone-900 outline-none focus:border-[#9A3412] focus:ring-2 focus:ring-[#9A3412]/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-12 w-full items-center justify-center rounded-xl bg-[#9A3412] px-4 py-3 text-base font-bold text-white shadow-sm transition hover:bg-[#7C2D12] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Entrando..." : "Entrar no sistema"}
          </button>
        </form>
      </div>
    </div>
  );
}
