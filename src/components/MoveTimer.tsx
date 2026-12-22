"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useDismiss } from "./useDismiss";

/**
 * Bewegungs-Timer: erinnert nach einer einstellbaren Zeit ans Aufstehen.
 * Nur eine stille Benachrichtigung (kein Alarmton) und ein Hinweis in der App.
 * Der Zustand liegt in localStorage, gilt also nur auf diesem Gerät und übersteht ein Neuladen.
 */

const STORE = "el-manana-move";
const PRESETS = [30, 45, 60, 90];
const SNOOZE_MIN = 5;
/** So lange nach Ablauf (Laptop zugeklappt, App geschlossen) zählt die Zeit neu, statt zu erinnern. */
const STALE_MS = 60 * 60_000;

interface MoveState {
  minutes: number;
  /** Ablaufzeit (ms), null = Timer aus */
  endsAt: number | null;
  /** abgelaufen, wartet auf eine Reaktion */
  due: boolean;
}

function read(): MoveState {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<MoveState> | null;
    return { minutes: clampMinutes(Number(s?.minutes) || 45), endsAt: typeof s?.endsAt === "number" ? s.endsAt : null, due: s?.due === true };
  } catch {
    return { minutes: 45, endsAt: null, due: false };
  }
}

const clampMinutes = (n: number) => Math.min(240, Math.max(1, Math.round(n)));

const permission = (): NotificationPermission | "unsupported" => ("Notification" in window ? Notification.permission : "unsupported");

async function notify() {
  if (permission() !== "granted") return;
  const title = "🧍 Zeit aufzustehen";
  const options: NotificationOptions = {
    body: "Du sitzt schon eine Weile. Beweg dich ein wenig.",
    icon: "/icons/icon-192.png",
    tag: "el-manana-move", // ersetzt eine ältere Erinnerung statt sich zu stapeln
    silent: true,
    requireInteraction: true,
  };
  try {
    // Über den Service Worker (auf Android Pflicht); ohne ihn direkt
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.active) return await reg.showNotification(title, options);
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch (err) {
    console.warn("Benachrichtigung nicht möglich", err);
  }
}

async function closeNotifications() {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  const open = await reg?.getNotifications({ tag: "el-manana-move" }).catch(() => []);
  open?.forEach((n) => n.close());
}

export default function MoveTimer() {
  const [state, setState] = useState(read);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const [perm, setPerm] = useState(permission);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  function save(next: MoveState) {
    localStorage.setItem(STORE, JSON.stringify(next));
    setState(next);
    setNow(Date.now());
  }

  // Zweiter Tab: Änderungen übernehmen
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORE) setState(read());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const tick = useEffectEvent(() => {
    const t = Date.now();
    setNow(t);
    const current = read(); // ein anderer Tab kann schon erinnert haben
    if (current.endsAt === null || current.due) {
      setState(current);
      return;
    }
    if (t < current.endsAt) return;
    if (t - current.endsAt > STALE_MS) {
      save({ ...current, endsAt: t + current.minutes * 60_000 });
      return;
    }
    save({ ...current, due: true });
    void notify();
  });

  const running = state.endsAt !== null && !state.due;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(tick, 1000);
    // nach dem Aufwachen bzw. Tab-Wechsel sofort prüfen
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running]);

  async function start() {
    save({ ...state, endsAt: Date.now() + state.minutes * 60_000, due: false });
    if (permission() === "default") await Notification.requestPermission().catch(() => undefined);
    const p = permission();
    setPerm(p);
    if (p === "granted") setOpen(false); // sonst offen lassen: der Hinweis dort erklärt, was fehlt
  }

  function restart(minutes: number) {
    save({ ...state, endsAt: Date.now() + minutes * 60_000, due: false });
    void closeNotifications();
  }

  function stop() {
    save({ ...state, endsAt: null, due: false });
    setOpen(false);
    void closeNotifications();
  }

  const left = state.endsAt === null ? 0 : Math.max(0, state.endsAt - now);
  const leftLabel = left > 60_000 ? `${Math.ceil(left / 60_000)} Min.` : `${Math.ceil(left / 1000)} Sek.`;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          setPerm(permission());
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-label={running ? `Bewegungs-Timer, noch ${leftLabel}` : "Bewegungs-Timer"}
        title="Erinnerung ans Aufstehen"
        className={`flex items-center gap-1 text-sm tabular-nums ${
          running ? "font-medium text-orange-700 dark:text-orange-400" : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
        }`}
      >
        <span aria-hidden className="emoji text-lg leading-none">
          ⏱️
        </span>
        {running && leftLabel}
      </button>

      {open && (
        <div className="fixed inset-x-4 top-20 z-30 rounded-xl border border-black/10 bg-white p-4 text-sm shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72 dark:border-white/10 dark:bg-neutral-900">
          <h2 className="font-semibold">Aufstehen und bewegen</h2>
          {running ? (
            <p className="mt-1 text-neutral-500">Nächste Erinnerung in {leftLabel}</p>
          ) : (
            <>
              <p className="mt-1 text-neutral-500">Erinnere mich nach:</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => save({ ...state, minutes: p })}
                    aria-pressed={state.minutes === p}
                    className={`rounded-full border px-3 py-1 ${
                      state.minutes === p
                        ? "border-orange-500 bg-orange-500/10 text-orange-700 dark:text-orange-400"
                        : "border-neutral-300 hover:border-orange-500 dark:border-neutral-700"
                    }`}
                  >
                    {p}
                  </button>
                ))}
                <label className="flex items-center gap-1">
                  <input
                    // key: Voreinstellung gewählt → Feld zeigt den neuen Wert
                    key={state.minutes}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={240}
                    defaultValue={state.minutes}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (v > 0) save({ ...state, minutes: clampMinutes(v) });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    aria-label="Minuten"
                    className="w-16 rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-center outline-none focus:border-orange-500 dark:border-neutral-700"
                  />
                  Min.
                </label>
              </div>
            </>
          )}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => (running ? restart(state.minutes) : void start())}
              className="rounded-lg bg-orange-600 px-3 py-2 font-medium text-white hover:bg-orange-700"
            >
              {running ? "Neu starten" : "Start"}
            </button>
            {running && (
              <button type="button" onClick={stop} className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700">
                Ausschalten
              </button>
            )}
          </div>
          <p className={`mt-3 text-xs ${perm === "denied" || perm === "unsupported" ? "text-red-600 dark:text-red-400" : "text-neutral-500"}`}>
            {perm === "denied"
              ? "Benachrichtigungen sind blockiert. Erlaube sie in den Browser-Einstellungen für diese Seite, sonst siehst du die Erinnerung nur in der App."
              : perm === "unsupported"
                ? "Dieser Browser kann hier keine Benachrichtigungen zeigen. Du siehst die Erinnerung nur in der App."
                : "Du bekommst eine Benachrichtigung ohne Ton. Lass die App dafür im Hintergrund offen."}
          </p>
        </div>
      )}

      {state.due && (
        <div
          role="alert"
          className="fixed inset-x-4 top-4 z-40 mx-auto max-w-md rounded-xl border border-orange-500 bg-white p-4 text-sm shadow-xl dark:bg-neutral-900"
        >
          <p className="font-semibold">
            <span className="emoji">🧍</span> Zeit aufzustehen
          </p>
          <p className="mt-1 text-neutral-500">Beweg dich ein wenig. Danach läuft der Timer wieder {state.minutes} Minuten.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => restart(state.minutes)}
              className="rounded-lg bg-orange-600 px-3 py-2 font-medium text-white hover:bg-orange-700"
            >
              Bewegt, weiter
            </button>
            <button type="button" onClick={() => restart(SNOOZE_MIN)} className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700">
              In {SNOOZE_MIN} Min.
            </button>
            <button type="button" onClick={stop} className="px-3 py-2 text-neutral-500 underline">
              Ausschalten
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
