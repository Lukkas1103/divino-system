import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, BellRing, Flame, Volume2, VolumeX } from "lucide-react";
import { DeliveryBadge } from "./StatusBadge";
import { useToast } from "../context/ToastContext";
import { api, ApiError } from "../lib/api";
import { formatTimeBR } from "../lib/datetime";
import type { QueueEntry } from "../types/api";

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    return null;
  }
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

/**
 * Toca um toque duplo urgente estilo iFood usando Web Audio API (sem depender de MP3 externo).
 */
export function playIfoodStyleAlarm(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) {
      return;
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, duration: 0.14 },
      { freq: 1174.66, start: 0.16, duration: 0.14 },
      { freq: 1318.51, start: 0.32, duration: 0.22 },
      { freq: 880, start: 0.7, duration: 0.14 },
      { freq: 1174.66, start: 0.86, duration: 0.14 },
      { freq: 1567.98, start: 1.02, duration: 0.28 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.35, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + note.start + note.duration
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }

    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.([300, 120, 300, 120, 450]);
    }
  } catch {
    // Ignorar caso o navegador bloqueie áudio antes da primeira interação
  }
}

export function isOrderDueForPrep(entry: QueueEntry, nowMs = Date.now()): boolean {
  if (entry.status !== "confirmado") {
    return false;
  }
  if (!entry.horario_previsto_preparacao) {
    return true;
  }
  const prepMs = new Date(entry.horario_previsto_preparacao).getTime();
  if (Number.isNaN(prepMs)) {
    return false;
  }
  return prepMs <= nowMs;
}

export function PrepAlarmMonitor() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [dueOrders, setDueOrders] = useState<QueueEntry[]>([]);
  const [muted, setMuted] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Guarda IDs silenciados temporariamente por 2 minutos (id -> timestamp de expiração)
  const snoozedUntilRef = useRef<Record<string, number>>({});

  // Desbloqueia o AudioContext no primeiro toque/clique do operador
  useEffect(() => {
    const unlock = () => {
      getAudioContext();
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const checkQueueForAlarms = useCallback(async () => {
    try {
      const queue = await api.queue();
      const now = Date.now();
      const activeDue = queue.filter((entry) => {
        if (!isOrderDueForPrep(entry, now)) {
          return false;
        }
        const snoozedUntil = snoozedUntilRef.current[entry.id] ?? 0;
        return now >= snoozedUntil;
      });
      setDueOrders(activeDue);
    } catch {
      // Silencioso em background
    }
  }, []);

  useEffect(() => {
    void checkQueueForAlarms();
    const pollTimer = window.setInterval(() => {
      void checkQueueForAlarms();
    }, 15000);
    return () => window.clearInterval(pollTimer);
  }, [checkQueueForAlarms]);

  // Enquanto houver pedido confirmado no horário de iniciar preparação e não estiver silenciado, toca a cada 3,2s
  useEffect(() => {
    if (dueOrders.length === 0 || muted) {
      return;
    }
    playIfoodStyleAlarm();
    const alarmInterval = window.setInterval(() => {
      playIfoodStyleAlarm();
    }, 3200);
    return () => window.clearInterval(alarmInterval);
  }, [dueOrders, muted]);

  function snoozeAllForTwoMinutes() {
    const expire = Date.now() + 2 * 60 * 1000;
    for (const ord of dueOrders) {
      snoozedUntilRef.current[ord.id] = expire;
    }
    setDueOrders([]);
    showToast("Alarme pausado por 2 minutos para os pedidos atuais.", "info");
  }

  async function handleStartPrepNow(entry: QueueEntry) {
    if (busyId) {
      return;
    }
    setBusyId(entry.id);
    try {
      await api.orders.prepare(entry.id);
      showToast(
        `Pedido #${entry.numero} preparado e marcado como pronto!`,
        "success"
      );
      setDueOrders((prev) => prev.filter((item) => item.id !== entry.id));
      void checkQueueForAlarms();
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : "Não foi possível iniciar a preparação.",
        "error"
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      {/* Botão compacto de status/teste do som do alarme */}
      <div className="df-card mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2.5 text-[#23120B]">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FFF3D6] text-[#C8281E]">
            <Bell className="h-4 w-4" />
          </span>
          <span className="font-semibold">
            Alarme de preparo:{" "}
            <strong className={muted ? "text-[#B41E17]" : "text-emerald-700"}>
              {muted ? "Silenciado" : "Ativo (toca no horário de preparar)"}
            </strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMuted(false);
              playIfoodStyleAlarm();
            }}
            className="rounded-xl border border-[#F2CEB8] bg-[#FFF9F2] px-3 py-1.5 font-bold text-[#C8281E] transition hover:bg-[#FFF0DF]"
          >
            Testar som
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 font-bold transition ${
              muted
                ? "bg-[#FEF3C7] text-[#92400E]"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            {muted ? (
              <>
                <VolumeX className="h-3.5 w-3.5" /> Ativar som
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5" /> Mutar
              </>
            )}
          </button>
        </div>
      </div>

      {/* Alerta estilo iFood quando há pedido na hora de iniciar preparação */}
      {dueOrders.length > 0 ? (
        <div
          role="alert"
          className="mb-5 animate-pulse rounded-3xl border-2 border-[#F5B82E] bg-gradient-to-r from-[#B41E17] via-[#C8281E] to-[#EA580C] p-4 text-white shadow-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/20 pb-3">
            <div className="flex items-center gap-2.5">
              <BellRing className="h-6 w-6 shrink-0 animate-bounce text-amber-200" />
              <div>
                <p className="text-base font-extrabold tracking-tight">
                  HORA DE INICIAR A PREPARAÇÃO ({dueOrders.length}{" "}
                  {dueOrders.length === 1 ? "PEDIDO" : "PEDIDOS"})
                </p>
                <p className="text-xs text-rose-100">
                  O horário de preparo chegou. Inicie a preparação para parar o alarme.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={snoozeAllForTwoMinutes}
                className="min-h-10 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/25"
              >
                Lembrar em 2 min
              </button>
              <button
                type="button"
                onClick={() => navigate("/fila")}
                className="min-h-10 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-rose-700 hover:bg-rose-50"
              >
                Abrir Fila
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {dueOrders.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col justify-between gap-2.5 rounded-xl bg-white p-3.5 text-stone-900 shadow-sm"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums text-lg font-extrabold text-stone-900">
                        #{entry.numero}
                      </span>
                      <DeliveryBadge type={entry.tipo_entrega} />
                    </div>
                    <span className="tabular-nums rounded-md bg-rose-100 px-2 py-0.5 text-xs font-extrabold text-rose-900">
                      Preparo:{" "}
                      {entry.horario_previsto_preparacao
                        ? formatTimeBR(entry.horario_previsto_preparacao)
                        : "AGORA"}
                    </span>
                  </div>

                  <p className="text-sm font-bold text-stone-800">
                    {entry.cliente_nome || "Cliente não informado"}
                  </p>

                  {entry.itens && entry.itens.length > 0 ? (
                    <ul className="text-xs font-semibold text-stone-700">
                      {entry.itens.map((it) => (
                        <li key={it.id}>
                          • {it.quantidade}x {it.produto_nome}
                          {it.observacoes ? ` (${it.observacoes})` : ""}
                          {typeof it.com_acompanhamentos === "boolean"
                            ? ` — ${it.com_acompanhamentos ? "com" : "sem"} batata e farofa`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                <button
                  type="button"
                  disabled={busyId === entry.id}
                  onClick={() => void handleStartPrepNow(entry)}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C8281E] to-[#EA580C] px-3 py-2 text-xs font-extrabold text-white hover:brightness-105 disabled:opacity-60"
                >
                  <Flame className="h-4 w-4" />
                  {busyId === entry.id
                    ? "Iniciando..."
                    : "Iniciar Preparação Agora"}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
