import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#D8CFC8] bg-[#F7F6F4] px-6 py-12 text-center shadow-2xs">
      {icon ? (
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF3E6] text-[#EA580C]">
          {icon}
        </div>
      ) : null}
      <h3 className="font-brand text-base font-extrabold text-[#23120B]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-stone-600">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-rose-950 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
        <p className="text-sm font-medium">{message}</p>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-sm font-semibold text-rose-900 hover:bg-rose-100"
        >
          <RefreshCw className="h-4 w-4" />
          Tentar novamente
        </button>
      ) : null}
    </div>
  );
}
