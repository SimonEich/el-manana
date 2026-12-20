"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import type { Location, Meditation, Task, Workout } from "@/lib/db";
import { addMonths, formatMonth, monthEnd, monthGrid, monthStart, parseDay, today, weekDays } from "@/lib/dates";
import { countryName, flag } from "@/lib/countries";
import { locationsBetween, meditationsBetween, projectItemsBetween, tasksInRange, workoutsBetween } from "@/lib/repo";
import { trainingKind, workoutEmoji } from "@/lib/training";
import { formatHeight, useSurf, wavelength, type SurfDay } from "@/lib/surf";
import { ITEM_EMOJI } from "./ProjectsView";
import CountryDialog from "./CountryDialog";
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
  const [countryRange, setCountryRange] = useState<{ from: string; to: string } | null>(null);
  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem(MODE_KEY, m);
  };

  function openCountry() {
    if (mode === "week") {
      const days = weekDays(day);
      setCountryRange({ from: days[0], to: days[6] });
    } else if (mode === "month") {
      setCountryRange({ from: monthStart(day), to: monthEnd(day) });
    } else {
      setCountryRange({ from: today(), to: today() });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-center gap-2">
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
        <button
          type="button"
          onClick={openCountry}
          title="Land für einen Zeitraum eintragen"
          aria-label="Land für einen Zeitraum eintragen"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 text-base hover:border-orange-500 dark:border-neutral-800"
        >
          🌍
        </button>
      </div>
      {countryRange && <CountryDialog from={countryRange.from} to={countryRange.to} onClose={() => setCountryRange(null)} />}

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
  locations: Map<string, Location>;
  /** Meilensteine/Termine aus Projekten pro Tag, als Emoji-Text */
  milestones: Map<string, { milestone: boolean; title: string }[]>;
}

function useRange(from: string, to: string): RangeData | undefined {
  return useLiveQuery(
    async () => ({
      tasks: await tasksInRange(from, to),
      workouts: await workoutsBetween(from, to),
      meditations: await meditationsBetween(from, to),
      locations: await locationsBetween(from, to),
      milestones: (await projectItemsBetween(from, to)).reduce((m, i) => {
        const list = m.get(i.day) ?? [];
        list.push({ milestone: i.kind === "milestone", title: `${i.project.emoji} ${i.project.name}: ${ITEM_EMOJI[i.kind]} ${i.title}` });
        return m.set(i.day, list);
      }, new Map<string, { milestone: boolean; title: string }[]>()),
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
  const surf = useSurf();
  const t = today();
  const isCurrent = t >= from && t <= to;
  const { gridRef, selection, dialog, closeDialog, onPointerDown, consumeClick } = useRangeSelect();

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
        <div ref={gridRef} onPointerDown={onPointerDown} className="grid select-none grid-cols-7 gap-1">
          {monthGrid(day)
            .flat()
            .map((d) => {
              const inMonth = d >= from && d <= to;
              if (!inMonth) return <div key={d} />;
              const tasks = (data?.tasks ?? []).filter((x) => x.day === d);
              const workout = data?.workouts.get(d);
              const meditated = Boolean(data?.meditations.get(d)?.done);
              const country = data?.locations.get(d)?.country;
              return (
                <DayCell
                  country={country}
                  key={d}
                  day={d}
                  isToday={d === t}
                  past={d < t}
                  tasks={tasks}
                  workout={workout}
                  meditated={meditated}
                  milestones={data?.milestones.get(d)}
                  surf={surf?.days[d]}
                  selected={Boolean(selection && d >= selection.from && d <= selection.to)}
                  onOpen={() => !consumeClick() && onOpenDay(d)}
                />
              );
            })}
        </div>
        <Legend />
        <p className="mt-2 text-center text-xs text-neutral-500">
          Über mehrere Tage ziehen (am Handy: kurz gedrückt halten, dann ziehen), um ein Land für den Zeitraum einzutragen.
        </p>
      </section>
      {dialog && <CountryDialog from={dialog.from} to={dialog.to} onClose={closeDialog} />}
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
  country,
  milestones,
  surf,
  selected,
  onOpen,
}: {
  surf?: SurfDay;
  milestones?: { milestone: boolean; title: string }[];
  country?: string;
  selected: boolean;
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
    country ? countryName(country) : null,
    ...(milestones ?? []).map((m) => m.title),
    surf ? `Wellen bis ${formatHeight(surf.height)}${surf.period ? `, ${Math.round(surf.period)} s Periode, Abstand ca. ${wavelength(surf.period)} m` : ""}` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <button
      type="button"
      data-day={day}
      onClick={onOpen}
      onContextMenu={(e) => e.preventDefault()}
      title={label}
      aria-label={label}
      className={`flex aspect-square min-h-12 flex-col items-center justify-between rounded-lg border p-1 text-xs transition-colors hover:border-orange-400/60 ${
        selected
          ? "border-orange-500 bg-orange-500/25"
          : `${isToday ? "border-orange-500 ring-1 ring-orange-500/50" : "border-black/10 dark:border-white/10"} bg-white dark:bg-neutral-900`
      } [-webkit-touch-callout:none]`}
    >
      <span className="flex w-full items-start justify-between leading-none">
        <span className={isToday ? "font-semibold text-orange-600" : "text-neutral-500"}>{Number(day.slice(8))}</span>
        {country && <span className="text-base leading-none sm:text-xl">{flag(country)}</span>}
      </span>
      <span className="flex items-center gap-0.5 text-base leading-none">
        {milestones?.[0] && <span className="text-sm">{milestones.some((m) => m.milestone) ? "🏁" : "📌"}</span>}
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
            {workout ? workoutEmoji(workout) : training.emoji}
          </span>
        )}
      </span>
      {surf && (
        <span className="text-[10px] leading-none whitespace-nowrap tabular-nums text-sky-700 dark:text-sky-300">
          🌊{surf.height.toLocaleString("de-CH", { maximumFractionDigits: 1 })}
        </span>
      )}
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
      <span>🏁 Meilenstein · 📌 Projekttermin · 🌊 Wellenhöhe in m</span>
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
      <CountryYearBar year={year} locations={data ? [...data.locations.values()] : []} />

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {months.map((m) => {
          const end = monthEnd(m);
          const inRange = (d: string | null) => d !== null && d >= m && d <= end;
          const s = summarize(
            data && {
              tasks: data.tasks.filter((x) => inRange(x.day)),
              workouts: new Map([...data.workouts].filter(([d]) => inRange(d))),
              meditations: new Map([...data.meditations].filter(([d]) => inRange(d))),
              milestones: new Map(),
              locations: new Map(),
            },
          );
          const monthCountries = topCountries(data ? [...data.locations.values()].filter((l) => inRange(l.day)) : [], 3);
          const current = t >= m && t <= end;
          const future = m > t;
          const empty = s.tasksTotal + s.trainingsTotal + s.meditated === 0 && monthCountries.length === 0;
          return (
            <button
              key={m}
              type="button"
              onClick={() => onOpenMonth(m)}
              className={`flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors hover:border-orange-400/60 ${
                current ? "border-orange-500 ring-1 ring-orange-500/50" : "border-black/10 dark:border-white/10"
              } ${future && empty ? "opacity-50" : ""} bg-white dark:bg-neutral-900`}
            >
              <span className="flex items-center justify-between gap-1">
                <span className={`text-sm font-semibold capitalize ${current ? "text-orange-600" : ""}`}>{formatMonth(m, false)}</span>
                {monthCountries.length > 0 && (
                  <span className="text-lg leading-none" title={monthCountries.map((c) => `${countryName(c.code)}: ${c.days} Tage`).join(", ")}>
                    {monthCountries.map((c) => flag(c.code)).join("")}
                  </span>
                )}
              </span>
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

// ---------------------------------------------------------------------------
// Länder im Jahr (segmentierter Balken = immer 1 ganzes Jahr)
// ---------------------------------------------------------------------------

function topCountries(locations: Location[], limit: number) {
  const counts = new Map<string, number>();
  for (const l of locations) counts.set(l.country, (counts.get(l.country) ?? 0) + 1);
  return [...counts.entries()]
    .map(([code, days]) => ({ code, days }))
    .sort((a, b) => b.days - a.days || a.code.localeCompare(b.code))
    .slice(0, limit);
}

// Kategorische Farben (validierte Reihenfolge, hell/dunkel); „Andere“ neutral.
const SLOT_CLASSES = [
  "bg-[#257de0] dark:bg-[#338ced]",
  "bg-[#f47230] dark:bg-[#e76624]",
  "bg-[#00b894] dark:bg-[#00a888]",
  "bg-[#f2a600] dark:bg-[#d28e05]",
  "bg-[#ee7fac] dark:bg-[#e24d8b]",
];
const OTHER_CLASS = "bg-neutral-400 dark:bg-neutral-500";
const MAX_SEGMENTS = 5;

function CountryYearBar({ year, locations }: { year: string; locations: Location[] }) {
  const yearDays = Math.round((parseDay(`${Number(year) + 1}-01-01`).getTime() - parseDay(`${year}-01-01`).getTime()) / 86_400_000);
  const all = topCountries(locations, Infinity);
  const shown = all.slice(0, all.length > MAX_SEGMENTS + 1 ? MAX_SEGMENTS : MAX_SEGMENTS + 1);
  const otherDays = all.slice(shown.length).reduce((sum, c) => sum + c.days, 0);
  const planned = all.reduce((sum, c) => sum + c.days, 0);
  const empty = yearDays - planned;

  const parts = [
    ...shown.map((c, i) => ({
      key: c.code,
      label: countryName(c.code),
      flag: flag(c.code),
      days: c.days,
      cls: SLOT_CLASSES[i] ?? OTHER_CLASS,
    })),
    ...(otherDays > 0 ? [{ key: "other", label: "Andere Länder", flag: "🌐", days: otherDays, cls: OTHER_CLASS }] : []),
  ];
  const pct = (days: number) => `${Math.round((days / yearDays) * 100)} %`;
  const summary = [
    ...parts.map((p) => `${p.label} ${p.days} Tage`),
    empty > 0 ? `nicht eingetragen ${empty} Tage` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <section className="rounded-xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-900">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">Länder {year}</h2>
      {/* Der Balken ist immer das ganze Jahr; nicht eingetragene Tage bleiben leer. */}
      <div
        role="img"
        aria-label={`Aufenthalt ${year}: ${summary || "noch nichts eingetragen"}`}
        className="flex h-7 w-full gap-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800"
      >
        {parts.map((p) => (
          <div
            key={p.key}
            title={`${p.label}: ${p.days} Tage (${pct(p.days)})`}
            style={{ width: `${(p.days / yearDays) * 100}%` }}
            className={`flex min-w-[3px] items-center overflow-hidden rounded px-1 text-sm ${p.cls}`}
          >
            {p.days / yearDays >= 0.04 && <span aria-hidden>{p.flag}</span>}
          </div>
        ))}
      </div>
      {parts.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">
          Noch keine Länder eingetragen. Tippe oben auf 🌍 oder auf der Tagesseite auf „Land?“.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-1.5 text-sm">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-2">
              <span className={`h-3 w-3 shrink-0 rounded-sm ${p.cls}`} aria-hidden />
              <span aria-hidden>{p.flag}</span>
              <span className="flex-1">{p.label}</span>
              <span className="tabular-nums text-neutral-600 dark:text-neutral-300">{p.days} Tage</span>
              <span className="w-12 text-right tabular-nums text-neutral-500">{pct(p.days)}</span>
            </li>
          ))}
          {empty > 0 && (
            <li className="flex items-center gap-2 text-neutral-500">
              <span className="h-3 w-3 shrink-0 rounded-sm border border-neutral-300 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800" aria-hidden />
              <span aria-hidden>·</span>
              <span className="flex-1">Nicht eingetragen</span>
              <span className="tabular-nums">{empty} Tage</span>
              <span className="w-12 text-right tabular-nums">{pct(empty)}</span>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Zeitraum im Monatskalender per Ziehen wählen
// Maus: drücken und über Tage ziehen. Touch: kurz halten (350 ms), dann ziehen –
// so bleibt normales Scrollen möglich. Ein Klick ohne Ziehen öffnet den Tag.
// ---------------------------------------------------------------------------

interface Gesture {
  id: number;
  anchor: string;
  current: string;
  x: number;
  y: number;
  touch: boolean;
  active: boolean;
  timer?: number;
}

function dayAt(x: number, y: number): string | null {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-day]")?.dataset.day ?? null;
}

function useRangeSelect() {
  const gridRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [sel, setSel] = useState<{ a: string; b: string } | null>(null);
  const [dialog, setDialog] = useState<{ from: string; to: string } | null>(null);

  useEffect(() => {
    const end = () => {
      const g = gesture.current;
      if (g?.timer) window.clearTimeout(g.timer);
      gesture.current = null;
      return g;
    };
    const onMove = (e: PointerEvent) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.id) return;
      if (!g.active) {
        if (g.touch) {
          // Finger bewegt sich vor Ablauf der Haltezeit → der Nutzer scrollt
          if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 10) end();
          return;
        }
        const d = dayAt(e.clientX, e.clientY);
        if (!d || d === g.anchor) return;
        g.active = true;
      }
      const d = dayAt(e.clientX, e.clientY);
      if (d && d !== g.current) {
        g.current = d;
        setSel({ a: g.anchor, b: d });
      }
    };
    const onUp = (e: PointerEvent) => {
      const g = gesture.current;
      if (!g || e.pointerId !== g.id) return;
      end();
      if (!g.active) return;
      suppressClick.current = true;
      setSel(null);
      const [from, to] = g.anchor <= g.current ? [g.anchor, g.current] : [g.current, g.anchor];
      setDialog({ from, to });
    };
    const onCancel = () => {
      end();
      setSel(null);
    };
    // Während des Ziehens am Handy nicht scrollen
    const onTouchMove = (e: TouchEvent) => {
      if (gesture.current?.active) e.preventDefault();
    };
    const grid = gridRef.current;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    grid?.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      grid?.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  function onPointerDown(e: React.PointerEvent) {
    suppressClick.current = false;
    if (e.button !== 0) return;
    const d = (e.target as HTMLElement).closest<HTMLElement>("[data-day]")?.dataset.day;
    if (!d) return;
    const g: Gesture = {
      id: e.pointerId,
      anchor: d,
      current: d,
      x: e.clientX,
      y: e.clientY,
      touch: e.pointerType !== "mouse",
      active: false,
    };
    if (g.touch) {
      g.timer = window.setTimeout(() => {
        if (gesture.current !== g) return;
        g.active = true;
        setSel({ a: d, b: d });
        navigator.vibrate?.(15);
      }, 350);
    }
    gesture.current = g;
  }

  /** true, wenn der Klick zu einem Ziehen gehörte (dann den Tag nicht öffnen). */
  function consumeClick() {
    const s = suppressClick.current;
    suppressClick.current = false;
    return s;
  }

  const selection = sel ? (sel.a <= sel.b ? { from: sel.a, to: sel.b } : { from: sel.b, to: sel.a }) : null;
  return { gridRef, selection, dialog, closeDialog: () => setDialog(null), onPointerDown, consumeClick };
}
