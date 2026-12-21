"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import type { Task } from "@/lib/db";
import { addDays, formatDayShort, formatRange, isoWeek, isWeekend, today, weekDays } from "@/lib/dates";
import { moveTask, notesInRange, locationsBetween, meditationsBetween, projectItemsBetween, scheduleOnFirstFreeDay, tasksInRange, toggleTask, workoutsBetween } from "@/lib/repo";
import { trainingKind, workoutEmoji } from "@/lib/training";
import { countryName, flag } from "@/lib/countries";
import { useCalendarEvents } from "@/lib/calendar";
import { formatHeight, useSurf, wavelength } from "@/lib/surf";
import { agendaRows } from "./Calendar";

/**
 * Wochenübersicht (KW): Tage Mo–So mit ihren Aufgaben, Bilanz der Woche
 * und offene Aufgaben aus der Vorwoche zum Einplanen.
 */
export default function WeekView({ day, onDayChange, onOpenDay }: {
  day: string;
  onDayChange: (day: string) => void;
  onOpenDay: (day: string) => void;
}) {
  const days = weekDays(day);
  const from = days[0];
  const to = days[6];
  const prevFrom = addDays(from, -7);
  const prevTo = addDays(from, -1);
  const isCurrentWeek = days.includes(today());

  const tasks = useLiveQuery(() => tasksInRange(from, to), [from, to]);
  const notes = useLiveQuery(() => notesInRange(from, to), [from, to]);
  const workouts = useLiveQuery(() => workoutsBetween(from, to), [from, to]);
  const meditations = useLiveQuery(() => meditationsBetween(from, to), [from, to]);
  const locations = useLiveQuery(() => locationsBetween(from, to), [from, to]);
  const calendar = useCalendarEvents(from, to);
  const surf = useSurf();
  const projectItems = useLiveQuery(() => projectItemsBetween(from, to), [from, to]);
  const leftovers = useLiveQuery(
    async () => (await tasksInRange(prevFrom, prevTo)).filter((t) => t.status === "open"),
    [prevFrom, prevTo],
  );
  const [message, setMessage] = useState<string | null>(null);

  const done = tasks?.filter((t) => t.status === "done").length ?? 0;
  const planned = tasks?.length ?? 0;
  const trainingsPlanned = [...(workouts?.values() ?? [])].filter((w) => w.kind !== "ruhetag");
  const trainingsDone = trainingsPlanned.filter((w) => w.done).length;
  const meditatedDays = [...(meditations?.values() ?? [])].filter((m) => m.done).length;

  async function schedule(task: Task) {
    // In der laufenden Woche ab heute einplanen, sonst ab Montag.
    const start = isCurrentWeek && today() > from ? today() : from;
    const target = await scheduleOnFirstFreeDay(task.id, start, to, isWeekend, (d) => addDays(d, 1));
    setMessage(target ? `„${task.title}“ → ${formatDayShort(target)}` : "Diese Woche ist kein Slot mehr frei.");
  }

  async function toBacklog(task: Task) {
    await moveTask(task.id, null);
    setMessage(`„${task.title}“ liegt jetzt im Backlog.`);
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Woche wählen */}
      <section className="flex items-center gap-2">
        <NavButton label="Vorherige Woche" onClick={() => onDayChange(addDays(day, -7))}>‹</NavButton>
        <div className="flex-1 text-center">
          <div className="text-lg font-semibold">KW {isoWeek(from)}</div>
          <div className="mt-1 flex items-center justify-center gap-2 text-xs text-neutral-500">
            <span>{formatRange(from, to)}</span>
            {!isCurrentWeek && (
              <button type="button" onClick={() => onDayChange(today())} className="underline hover:text-neutral-800 dark:hover:text-neutral-200">
                Diese Woche
              </button>
            )}
          </div>
        </div>
        <NavButton label="Nächste Woche" onClick={() => onDayChange(addDays(day, 7))}>›</NavButton>
      </section>

      {/* Bilanz */}
      <section className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Erledigt" value={done} />
        <Stat label="Offen" value={planned - done} />
        <Stat label="Notizen" value={notes?.length ?? 0} />
      </section>
      <section className="-mt-4 grid grid-cols-2 gap-2 text-center">
        <Stat label="Trainiert / geplant" value={`${trainingsDone} / ${trainingsPlanned.length}`} />
        <Stat label="Tage meditiert" value={meditatedDays} />
      </section>

      {/* Tage */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">Tage</h2>
        <ul className="flex flex-col gap-2">
          {days.map((d) => {
            const dayTasks = (tasks ?? []).filter((t) => t.day === d).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
            const noteCount = (notes ?? []).filter((n) => n.day === d).length;
            const weekend = isWeekend(d);
            const isToday = d === today();
            const workout = workouts?.get(d);
            const training = workout ? trainingKind(workout.kind) : null;
            return (
              <li
                key={d}
                onClick={() => onOpenDay(d)}
                title="Tag öffnen"
                className={`cursor-pointer rounded-xl border p-3 transition-colors hover:border-orange-400/60 ${
                  weekend
                    ? "border-violet-200 bg-violet-50/60 dark:border-violet-900/50 dark:bg-violet-950/20"
                    : "border-black/10 bg-white dark:border-white/10 dark:bg-neutral-900"
                } ${isToday ? "ring-2 ring-orange-500/50" : ""}`}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  {/* Klick wird von der ganzen Karte behandelt; der Button bleibt für die Tastatur. */}
                  <button type="button" className="text-sm font-semibold hover:underline">
                    {formatDayShort(d)}
                    {locations?.get(d) && (
                      <span className="ml-1.5 text-lg leading-none" title={countryName(locations.get(d)!.country)}>
                        {flag(locations.get(d)!.country)}
                      </span>
                    )}
                    {isToday && <span className="ml-2 text-xs font-medium text-orange-600">Heute</span>}
                  </button>
                  <span className="ml-auto flex items-center gap-1">
                    {surf?.days[d] && (
                      <span
                        title={`Wellen bis ${formatHeight(surf.days[d].height)}${
                          surf.days[d].period ? `, Periode ${Math.round(surf.days[d].period!)} s (Abstand ca. ${wavelength(surf.days[d].period!)} m)` : ""
                        } · Meerpunkt ${surf.km} km entfernt`}
                        className="whitespace-nowrap rounded-full bg-sky-500/15 px-2 py-0.5 text-xs tabular-nums text-sky-800 dark:text-sky-300"
                      >
                        🌊 {formatHeight(surf.days[d].height)}
                        {surf.days[d].period && <> · ↔ {wavelength(surf.days[d].period!)} m</>}
                      </span>
                    )}
                    {training && workout && (
                      <TrainingBadge
                        emoji={workoutEmoji(workout!)}
                        label={training.label}
                        state={workout.done ? "done" : d < today() ? "missed" : "planned"}
                      />
                    )}
                    {meditations?.get(d)?.done && (
                      <span
                        title={`Meditiert${meditations.get(d)?.minutes ? ` (${meditations.get(d)?.minutes} Min.)` : ""}`}
                        className="rounded-full bg-green-500/20 px-2 py-0.5 text-xs text-green-700 dark:text-green-400"
                      >
                        🪷 ✓
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-neutral-400">
                    {dayTasks.length}/3{noteCount > 0 && ` · ${noteCount} ${noteCount === 1 ? "Notiz" : "Notizen"}`}
                  </span>
                </div>
                {(() => {
                  const rows = agendaRows(calendar.events, projectItems, d);
                  if (rows.length === 0) return null;
                  return (
                    <ul className="mb-1 flex flex-col gap-0.5 text-xs text-neutral-500">
                      {rows.slice(0, 4).map((r) => (
                        <li key={r.key} className={`flex gap-2 ${r.done ? "line-through" : ""}`}>
                          <span className="shrink-0 whitespace-nowrap tabular-nums">
                            <span className="emoji">{r.icon}</span> {r.time}
                          </span>
                          <span className="min-w-0 truncate">{r.title}</span>
                        </li>
                      ))}
                      {rows.length > 4 && <li>+ {rows.length - 4} weitere</li>}
                    </ul>
                  );
                })()}
                {dayTasks.length === 0 ? (
                  <p className="text-sm text-neutral-400">{weekend ? "Wochenende" : "Nichts geplant"}</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {dayTasks.map((t) => (
                      <li key={t.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={t.status === "done"}
                          onChange={() => void toggleTask(t)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={t.title}
                          className="h-4 w-4 shrink-0 accent-orange-600"
                        />
                        <span className={t.status === "done" ? "text-neutral-400 line-through" : ""}>{t.title}</span>
                        {t.size && <span className="text-xs text-neutral-400">{t.size}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Offen aus der Vorwoche */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Offen aus KW {isoWeek(prevFrom)}
        </h2>
        {leftovers && leftovers.length === 0 && <p className="text-sm text-neutral-400">Nichts offen geblieben. 🎉</p>}
        <ul className="flex flex-col gap-2">
          {[...(leftovers ?? [])]
            .sort((a, b) => (a.day ?? "").localeCompare(b.day ?? ""))
            .map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-black/10 bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-neutral-900"
              >
                <span className="min-w-0 flex-1">
                  {t.title}
                  <span className="ml-2 text-xs text-neutral-400">aus {t.day && formatDayShort(t.day)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void schedule(t)}
                  className="rounded-lg bg-orange-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-orange-700"
                >
                  Einplanen
                </button>
                <button
                  type="button"
                  onClick={() => void toBacklog(t)}
                  className="rounded-lg px-2.5 py-1 text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  Backlog
                </button>
              </li>
            ))}
        </ul>
        {message && <p className="mt-2 text-sm text-orange-700 dark:text-orange-400">{message}</p>}
      </section>

      <p className="text-xs text-neutral-400">Wochenrückblick: in claude.ai mit dem El-Mañana-Connector „Mach mir einen Rückblick auf diese Woche“ fragen.</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-black/10 bg-white py-3 dark:border-white/10 dark:bg-neutral-900">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-xs text-neutral-500">{label}</div>
    </div>
  );
}

function NavButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex h-10 w-10 items-center justify-center rounded-full text-2xl text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
    >
      {children}
    </button>
  );
}

function TrainingBadge({ emoji, label, state }: { emoji: string; label: string; state: "planned" | "done" | "missed" }) {
  const styles = {
    done: "bg-green-500/20 text-green-700 dark:text-green-400",
    planned: "border border-dashed border-neutral-400 text-neutral-600 dark:border-neutral-600 dark:text-neutral-300",
    missed: "bg-neutral-100 text-neutral-400 line-through dark:bg-neutral-800",
  }[state];
  const suffix = { done: " ✓", planned: " · geplant", missed: "" }[state];
  const title = { done: "trainiert", planned: "geplant", missed: "nicht gemacht" }[state];
  return (
    <span title={`${label}: ${title}`} className={`rounded-full px-2 py-0.5 text-xs ${styles}`}>
      <span className="emoji">{emoji}</span> {label}
      {suffix}
    </span>
  );
}
