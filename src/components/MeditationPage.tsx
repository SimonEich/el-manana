"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { formatDayLong } from "@/lib/dates";
import { canCheckOff, meditationForDay, setMeditation } from "@/lib/repo";

const PRESETS = [5, 10, 15, 20, 30];
const LAST_MINUTES_KEY = "el-manana-meditation-minutes";

/** Button auf der Tagesseite: grün mit ✓, wenn meditiert. */
export function MeditationButton({ day, onOpen }: { day: string; onOpen: () => void }) {
  const meditation = useLiveQuery(() => meditationForDay(day), [day]);
  const done = Boolean(meditation?.done);
  return (
    <button
      type="button"
      onClick={onOpen}
      title={done ? `Meditiert${meditation?.minutes ? ` (${meditation.minutes} Min.)` : ""}` : "Meditation"}
      aria-label={done ? "Meditation: erledigt" : "Meditation"}
      className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 text-2xl transition-colors ${
        done
          ? "border-green-500 bg-green-500/20"
          : "border-dashed border-neutral-400 hover:border-orange-500 dark:border-neutral-600"
      }`}
    >
      <span aria-hidden className={done ? "" : "opacity-60 grayscale"}>
        🪷
      </span>
      {done && (
        <span
          aria-hidden
          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-green-500 text-xs font-bold text-white"
        >
          ✓
        </span>
      )}
    </button>
  );
}

// --- Gong (Web Audio, kein Sounddatei nötig) ---

function playGong(ctx: AudioContext) {
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.value = 0.6;
  master.connect(ctx.destination);
  // Teiltöne einer Klangschale, tiefe klingen länger nach
  const partials: [number, number, number][] = [
    [196, 0.5, 7],
    [392.5, 0.25, 5],
    [531, 0.2, 4],
    [784, 0.1, 3],
    [1052, 0.06, 2],
  ];
  for (const [freq, gain, decay] of partials) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + decay + 0.1);
  }
}

function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

type TimerState =
  | { status: "idle" }
  | { status: "running"; endsAt: number; totalMs: number }
  | { status: "paused"; remainingMs: number; totalMs: number }
  | { status: "finished"; totalMs: number };

/** Eigene Seite: Timer mit Gong und Haken „meditiert“. */
export default function MeditationPage({ day, onBack }: { day: string; onBack: () => void }) {
  const meditation = useLiveQuery(async () => (await meditationForDay(day)) ?? null, [day]);
  const allowed = canCheckOff(day);

  const [minutes, setMinutes] = useState(() => {
    const saved = Number(localStorage.getItem(LAST_MINUTES_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : 10;
  });
  const [timer, setTimer] = useState<TimerState>({ status: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const audioRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const running = timer.status === "running";

  // Ende erreicht: Gong, als meditiert eintragen
  const finish = useEffectEvent((totalMs: number) => {
    setTimer({ status: "finished", totalMs });
    if (audioRef.current) playGong(audioRef.current);
    if ("vibrate" in navigator) navigator.vibrate?.([400, 200, 400]);
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
    if (allowed) void setMeditation(day, true, Math.round(totalMs / 60000), true);
  });

  // Takt, solange der Timer läuft (Restzeit wird aus der Endzeit berechnet)
  useEffect(() => {
    if (timer.status !== "running") return;
    const { endsAt, totalMs } = timer;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= endsAt) {
        clearInterval(id);
        finish(totalMs);
      }
    }, 250);
    return () => clearInterval(id);
  }, [timer]);

  // Aufräumen beim Verlassen
  useEffect(
    () => () => {
      void wakeLockRef.current?.release().catch(() => undefined);
      void audioRef.current?.close().catch(() => undefined);
    },
    [],
  );

  async function start() {
    // AudioContext muss in einer Nutzeraktion entstehen (sonst bleibt der Gong stumm, v. a. auf iOS)
    if (!audioRef.current) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) audioRef.current = new Ctor();
    }
    await audioRef.current?.resume().catch(() => undefined);
    try {
      const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } })
        .wakeLock;
      wakeLockRef.current = (await wl?.request("screen")) ?? null;
    } catch {
      /* Bildschirm darf ausgehen – Timer läuft über die Endzeit trotzdem richtig */
    }
    const t = Date.now();
    setNow(t);
    if (timer.status === "paused") {
      setTimer({ status: "running", endsAt: t + timer.remainingMs, totalMs: timer.totalMs });
    } else {
      const totalMs = minutes * 60_000;
      localStorage.setItem(LAST_MINUTES_KEY, String(minutes));
      setTimer({ status: "running", endsAt: t + totalMs, totalMs });
    }
  }

  function pause() {
    if (timer.status !== "running") return;
    setTimer({ status: "paused", remainingMs: timer.endsAt - Date.now(), totalMs: timer.totalMs });
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
  }

  function reset() {
    setTimer({ status: "idle" });
    void wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
  }

  const totalMs = timer.status === "idle" ? minutes * 60_000 : timer.totalMs;
  const remainingMs =
    timer.status === "running"
      ? timer.endsAt - now
      : timer.status === "paused"
        ? timer.remainingMs
        : timer.status === "finished"
          ? 0
          : totalMs;
  const progress = totalMs > 0 ? 1 - remainingMs / totalMs : 0;
  const R = 92;
  const C = 2 * Math.PI * R;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="flex h-10 items-center gap-1 rounded-full pr-3 pl-2 text-neutral-500 hover:bg-neutral-200 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
        >
          <span className="text-2xl leading-none">‹</span> Zurück
        </button>
        <div className="flex-1 text-center">
          <div className="text-lg font-semibold">Meditation</div>
          <div className="text-xs text-neutral-500">{formatDayLong(day)}</div>
        </div>
        <div className="w-[84px]" />
      </header>

      {/* Timer */}
      <section className="flex flex-col items-center gap-5">
        <div className="relative h-56 w-56">
          <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
            <circle cx="100" cy="100" r={R} fill="none" strokeWidth="8" className="stroke-neutral-200 dark:stroke-neutral-800" />
            <circle
              cx="100"
              cy="100"
              r={R}
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - Math.min(1, Math.max(0, progress)))}
              className={timer.status === "finished" ? "stroke-green-500" : "stroke-orange-500"}
              style={{ transition: running ? "stroke-dashoffset 250ms linear" : undefined }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-5xl font-light tabular-nums" aria-live="off">
              {formatClock(remainingMs)}
            </span>
            <span className="mt-1 text-xs text-neutral-500">
              {timer.status === "finished" ? "Fertig 🙏" : timer.status === "paused" ? "Pausiert" : running ? "Atmen …" : "Minuten wählen"}
            </span>
          </div>
        </div>

        {timer.status === "idle" && (
          <div className="flex flex-col items-center gap-3">
            <div className="flex items-center gap-3">
              <StepButton label="Eine Minute weniger" onClick={() => setMinutes((m) => Math.max(1, m - 1))}>
                −
              </StepButton>
              <label className="flex items-baseline gap-1">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={180}
                  value={minutes}
                  onChange={(e) => {
                    const v = Math.round(Number(e.target.value));
                    if (Number.isFinite(v)) setMinutes(Math.min(180, Math.max(1, v)));
                  }}
                  aria-label="Minuten"
                  className="w-16 rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-center text-xl outline-none focus:border-orange-500 dark:border-neutral-700"
                />
                <span className="text-sm text-neutral-500">Min.</span>
              </label>
              <StepButton label="Eine Minute mehr" onClick={() => setMinutes((m) => Math.min(180, m + 1))}>
                +
              </StepButton>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setMinutes(p)}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    minutes === p
                      ? "border-orange-500 bg-orange-500/10 text-orange-700 dark:text-orange-400"
                      : "border-neutral-300 text-neutral-600 hover:border-orange-500 dark:border-neutral-700 dark:text-neutral-300"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-3">
          {running ? (
            <button type="button" onClick={pause} className="rounded-xl bg-neutral-200 px-6 py-3 font-medium dark:bg-neutral-800">
              Pause
            </button>
          ) : timer.status !== "finished" ? (
            <button type="button" onClick={start} className="rounded-xl bg-orange-600 px-6 py-3 font-medium text-white hover:bg-orange-700">
              {timer.status === "paused" ? "Weiter" : "Start"}
            </button>
          ) : null}
          {timer.status !== "idle" && (
            <button
              type="button"
              onClick={reset}
              className="rounded-xl border border-neutral-300 px-6 py-3 font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
            >
              {timer.status === "finished" ? "Neuer Timer" : "Abbrechen"}
            </button>
          )}
        </div>
        <p className="text-center text-xs text-neutral-500">
          Am Ende ertönt ein Gong. Lass die App dafür offen; der Bildschirm bleibt an, solange der Timer läuft.
        </p>
      </section>

      {/* Haken */}
      <section
        className={`flex items-center gap-4 rounded-2xl border-2 p-4 transition-colors ${
          meditation?.done ? "border-green-500 bg-green-500/10" : "border-neutral-200 dark:border-neutral-800"
        }`}
      >
        <span className="text-4xl" aria-hidden>
          🪷
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{meditation?.done ? "Meditiert" : "Meditiert?"}</div>
          <div className="text-sm text-neutral-500">
            {!allowed
              ? "Abhaken geht erst an dem Tag selbst."
              : meditation?.minutes
                ? `${meditation.minutes} Min. mit dem Timer`
                : "Auch mit einer anderen App – einfach abhaken."}
          </div>
        </div>
        <input
          type="checkbox"
          checked={Boolean(meditation?.done)}
          disabled={!allowed}
          onChange={(e) => void setMeditation(day, e.target.checked)}
          aria-label="Meditiert"
          className="h-8 w-8 cursor-pointer accent-green-600 disabled:cursor-not-allowed disabled:opacity-40"
        />
      </section>
    </div>
  );
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex h-10 w-10 items-center justify-center rounded-full border border-neutral-300 text-xl text-neutral-600 hover:border-orange-500 dark:border-neutral-700 dark:text-neutral-300"
    >
      {children}
    </button>
  );
}
