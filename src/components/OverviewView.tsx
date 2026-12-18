"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import type { Meditation, Task, Workout } from "@/lib/db";
import { addMonths, formatMonth, monthEnd, monthGrid, monthStart, today } from "@/lib/dates";
import { meditationsBetween, tasksInRange, workoutsBetween } from "@/lib/repo";
import { trainingKind } from "@/lib/training";
import WeekView from "./WeekView";

type Mode = "week" | "month" | "year";
const MODE_KEY = "el-manana-overview-mode";

/** Reiter „Woche“ mit Umschalter Woche / Monat / Jahr. */
export default function OverviewView({
  day,
  onDayChange,
  onOpenDay,
}: {
  day: string;
  onDayChange: (day: string) => void;
  onOpenDay: (day: string) => void;
}) {
  const [mode, setModeState] = useState<Mode>(() => {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === "month" || saved === "year" ? saved : "week";
  });
  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem(MODE_KEY, m);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-center">
        <div className="inline-flex rounded-lg border border-neutral-200 p-0.5 text-sm dark:border-neutral-800" role="tablist">
          {(
            [
              ["week", "Woche"],
              ["month", "Monat"],
              ["year", "Jahr"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-md px-4 py-1 transition-colors ${
                mode === m
                  ? "bg-orange-600 font-medium text-white"
                  : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {mode === "week" && <WeekView day={day} onDayChange={onDayChange} onOpenDay={onOpenDay} />}
      {mode === "month" && <MonthView day={day} onDayChange={onDayChange} onOpenDay={onOpenDay} />}
      {mode === "year" && (
        <YearView
          day={day}
          onDayChange={onDayChange}
          onOpenMonth={(d) => {
            onDayChange(d);
            setMode("month");
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gemeinsames
// ---------------------------------------------------------------------------

interface RangeData {
  tasks: Task[];
  workouts: Map<string, Workout>;
  meditations: Map<string, Meditation>;
}

function useRange(from: string, to: string): RangeData | undefined {
  return useLiveQuery(
    async () => ({
      tasks: await tasksInRange(from, to),
      workouts: await workoutsBetween(from, to),
      meditations: await meditationsBetween(from, to),
    }),
    [from, to],
  );
}

function summarize(data: RangeData | undefined) {
  const tasks = data?.tasks ?? [];
  const trainings = [...(data?.workouts.values() ?? [])].filter((w) => w.kind !== "ruhetag");
  return {
    tasksDone: tasks.filter((t) => t.status === "done").length,
    tasksTotal: tasks.length,
    trainingsDone: trainings.filter((w) => w.done).length,
    trainingsTotal: trainings.length,
    meditated: [...(data?.meditations.values() ?? [])].filter((m) => m.done).length,
  };
}

function Stats({ s }: { s: ReturnType<typeof summarize> }) {
  return (
    <section className="grid grid-cols-3 gap-2 text-center">
      <Stat label="Aufgaben erledigt" value={`${s.tasksDone} / ${s.tasksTotal}`} />
      <Stat label="Trainiert / geplant" value={`${s.trainingsDone} / ${s.trainingsTotal}`} />
      <Stat label="Tage meditiert" value={String(s.meditated)} />
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-black/10 bg-white py-3 dark:border-white/10 dark:bg-neutral-900">
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-neutral-500">{label}</div>
    </div>
  );
}

function Header({
  title,
  onPrev,
  onNext,
  onToday,
  todayLabel,
}: {
  title: string;
  onPrev: () => void;
  onNext: () => void;
  onToday?: () => void;
  todayLabel: string;
}) {
  const nav =
    "flex h-10 w-10 items-center justify-center rounded-full text-2xl text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800";
  return (
    <section className="flex items-center gap-2">
      <button type="button" onClick={onPrev} aria-label="Zurück" className={nav}>
        ‹
      </button>
      <div className="flex-1 text-center">
        <div className="text-lg font-semibold capitalize">{title}</div>
        {onToday && (
          <button type="button" onClick={onToday} className="mt-1 text-xs text-neutral-500 underline hover:text-neutral-800 dark:hover:text-neutral-200">
            {todayLabel}
          </button>
        )}
      </div>
      <button type="button" onClick={onNext} aria-label="Weiter" className={nav}>
        ›
      </button>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Monat
// ---------------------------------------------------------------------------

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

function MonthView({
  day,
  onDayChange,
  onOpenDay,
}: {
  day: string;
  onDayChange: (day: string) => void;
  onOpenDay: (day: string) => void;
}) {
  const from = monthStart(day);
  const to = monthEnd(day);
  const data = useRange(from, to);
  const t = today();
  const isCurrent = t >= from && t <= to;

  return (
    <div className="flex flex-col gap-6">
      <Header
        title={formatMonth(day)}
        onPrev={() => onDayChange(addMonths(from, -1))}
        onNext={() => onDayChange(addMonths(from, 1))}
        onToday={isCurrent ? undefined : () => onDayChange(t)}
        todayLabel="Dieser Monat"
      />
      <Stats s={summarize(data)} />

      <section>
        <div className="mb-1 grid grid-cols-7 gap-1 text-center text-xs text-neutral-500">
          {WEEKDAYS.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {monthGrid(day)
            .flat()
            .map((d) => {
              const inMonth = d >= from && d <= to;
              if (!inMonth) return <div key={d} />;
              const tasks = (data?.tasks ?? []).filter((x) => x.day === d);
              const workout = data?.workouts.get(d);
              const meditated = Boolean(data?.meditations.get(d)?.done);
              return (
                <DayCell
                  key={d}
                  day={d}
                  isToday={d === t}
                  past={d < t}
                  tasks={tasks}
                  workout={workout}
                  meditated={meditated}
                  onOpen={() => onOpenDay(d)}
                />
              );
            })}
        </div>
        <Legend />
      </section>
    </div>
  );
}

function DayCell({
  day,
  isToday,
  past,
  tasks,
  workout,
  meditated,
  onOpen,
}: {
  day: string;
  isToday: boolean;
  past: boolean;
  tasks: Task[];
  workout?: Workout;
  meditated: boolean;
  onOpen: () => void;
}) {
  const done = tasks.filter((t) => t.status === "done").length;
  const training = workout ? trainingKind(workout.kind) : null;
  const trainingState = !workout ? null : workout.done ? "done" : past ? "missed" : "planned";
  const label = [
    `${Number(day.slice(8))}.`,
    tasks.length ? `${done} von ${tasks.length} Aufgaben erledigt` : null,
    training ? `${training.label} ${trainingState === "done" ? "trainiert" : trainingState === "missed" ? "nicht gemacht" : "geplant"}` : null,
    meditated ? "meditiert" : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <button
      type="button"
      onClick={onOpen}
      title={label}
      aria-label={label}
      className={`flex aspect-square min-h-12 flex-col items-center justify-between rounded-lg border p-1 text-xs transition-colors hover:border-orange-400/60 ${
        isToday ? "border-orange-500 ring-1 ring-orange-500/50" : "border-black/10 dark:border-white/10"
      } bg-white dark:bg-neutral-900`}
    >
      <span className={`self-start leading-none ${isToday ? "font-semibold text-orange-600" : "text-neutral-500"}`}>
        {Number(day.slice(8))}
      </span>
      <span className="text-base leading-none">
        {training && (
          <span
            className={
              trainingState === "done"
                ? ""
                : trainingState === "missed"
                  ? "opacity-25 grayscale"
                  : "opacity-50"
            }
          >
            {training.emoji}
          </span>
        )}
      </span>
      <span className="flex h-2 items-center gap-0.5">
        {Array.from({ length: tasks.length }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 w-1.5 rounded-full ${i < done ? "bg-orange-500" : "border border-neutral-400 dark:border-neutral-600"}`}
          />
        ))}
        {meditated && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-green-500" />}
      </span>
    </button>
  );
}

function Legend() {
  return (
    <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-neutral-500">
      <span className="flex items-center gap-1">
        <span className="h-1.5 w-1.5 rounded-full bg-orange-500" /> Aufgabe erledigt
      </span>
      <span className="flex items-center gap-1">
        <span className="h-1.5 w-1.5 rounded-full border border-neutral-400" /> offen
      </span>
      <span className="flex items-center gap-1">
        <span className="h-1.5 w-1.5 rounded-full bg-green-500" /> meditiert
      </span>
      <span>Emoji blass = Training geplant / ausgelassen</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Jahr
// ---------------------------------------------------------------------------

function YearView({
  day,
  onDayChange,
  onOpenMonth,
}: {
  day: string;
  onDayChange: (day: string) => void;
  onOpenMonth: (day: string) => void;
}) {
  const year = day.slice(0, 4);
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const data = useRange(from, to);
  const t = today();
  const isCurrent = t.startsWith(year);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}-01`);

  return (
    <div className="flex flex-col gap-6">
      <Header
        title={year}
        onPrev={() => onDayChange(addMonths(day, -12))}
        onNext={() => onDayChange(addMonths(day, 12))}
        onToday={isCurrent ? undefined : () => onDayChange(t)}
        todayLabel="Dieses Jahr"
      />
      <Stats s={summarize(data)} />

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {months.map((m) => {
          const end = monthEnd(m);
          const inRange = (d: string | null) => d !== null && d >= m && d <= end;
          const s = summarize(
            data && {
              tasks: data.tasks.filter((x) => inRange(x.day)),
              workouts: new Map([...data.workouts].filter(([d]) => inRange(d))),
              meditations: new Map([...data.meditations].filter(([d]) => inRange(d))),
            },
          );
          const current = t >= m && t <= end;
          const future = m > t;
          const empty = s.tasksTotal + s.trainingsTotal + s.meditated === 0;
          return (
            <button
              key={m}
              type="button"
              onClick={() => onOpenMonth(m)}
              className={`flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors hover:border-orange-400/60 ${
                current ? "border-orange-500 ring-1 ring-orange-500/50" : "border-black/10 dark:border-white/10"
              } ${future && empty ? "opacity-50" : ""} bg-white dark:bg-neutral-900`}
            >
              <span className={`text-sm font-semibold capitalize ${current ? "text-orange-600" : ""}`}>{formatMonth(m, false)}</span>
              {empty ? (
                <span className="text-xs text-neutral-400">–</span>
              ) : (
                <span className="flex flex-col gap-0.5 text-xs text-neutral-600 dark:text-neutral-300">
                  <span>✓ {s.tasksDone} Aufgaben</span>
                  <span>
                    🏋️ {s.trainingsDone}
                    {s.trainingsTotal > s.trainingsDone && <span className="text-neutral-400"> / {s.trainingsTotal}</span>} Trainings
                  </span>
                  <span>🪷 {s.meditated} Tage</span>
                </span>
              )}
            </button>
          );
        })}
      </section>
    </div>
  );
}
