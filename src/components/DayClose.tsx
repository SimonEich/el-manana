"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import type { Task } from "@/lib/db";
import { addDays, formatDayShort, today } from "@/lib/dates";
import {
  canCheckOff,
  meditationForDay,
  moveTask,
  moveToNextFreeDay,
  overdueTasks,
  setMeditation,
  tasksForDay,
  toggleTask,
  updateWorkout,
  workoutForDay,
} from "@/lib/repo";
import { trainingKind, workoutEmoji } from "@/lib/training";

type Mode = { kind: "day"; day: string } | { kind: "overdue" };

/**
 * Hinweise auf der Tagesseite:
 *  - abends (ab 16 Uhr) bzw. an vergangenen Tagen mit offenen Aufgaben: „Tag abschliessen“
 *  - heute: offene Aufgaben von früheren Tagen
 */
export function DayCloseBanner({ day, onGoTo }: { day: string; onGoTo: (day: string) => void }) {
  const [hour] = useState(() => new Date().getHours());
  const [mode, setMode] = useState<Mode | null>(null);
  const t = today();
  const open = useLiveQuery(async () => (await tasksForDay(day)).filter((x) => x.status === "open").length, [day]);
  const overdue = useLiveQuery(async () => (day === t ? (await overdueTasks()).length : 0), [day, t]);

  const showClose = (open ?? 0) > 0 && (day < t || (day === t && hour >= 16));

  return (
    <>
      {(overdue ?? 0) > 0 && (
        <Banner
          icon="⏰"
          text={overdue === 1 ? "1 offene Aufgabe von früheren Tagen" : `${overdue} offene Aufgaben von früheren Tagen`}
          action="Ansehen"
          onClick={() => setMode({ kind: "overdue" })}
        />
      )}
      {showClose && (
        <Banner
          icon="🌙"
          text={`Tag abschliessen – ${open === 1 ? "1 Aufgabe" : `${open} Aufgaben`} offen`}
          action="Abschliessen"
          onClick={() => setMode({ kind: "day", day })}
        />
      )}
      {mode && (
        <DayCloseDialog
          mode={mode}
          onClose={() => setMode(null)}
          onGoTo={(d) => {
            setMode(null);
            onGoTo(d);
          }}
        />
      )}
    </>
  );
}

function Banner({ icon, text, action, onClick }: { icon: string; text: string; action: string; onClick: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm">
      <span aria-hidden className="text-lg">
        {icon}
      </span>
      <span className="flex-1">{text}</span>
      <button
        type="button"
        onClick={onClick}
        className="rounded-lg bg-orange-600 px-3 py-1 text-sm font-medium text-white hover:bg-orange-700"
      >
        {action}
      </button>
    </div>
  );
}

function DayCloseDialog({ mode, onClose, onGoTo }: { mode: Mode; onClose: () => void; onGoTo: (day: string) => void }) {
  const t = today();
  const day = mode.kind === "day" ? mode.day : t;
  // Ziel für „weiterschieben“: von früheren Tagen → heute, vom heutigen Tag → morgen
  const target = mode.kind === "overdue" || day < t ? t : addDays(day, 1);
  const targetLabel = target === t ? "Heute" : target === addDays(t, 1) ? "Morgen" : formatDayShort(target);

  const tasks = useLiveQuery(
    async () => (mode.kind === "day" ? await tasksForDay(mode.day) : await overdueTasks()),
    [mode.kind, day],
  );
  const workout = useLiveQuery(async () => (mode.kind === "day" ? await workoutForDay(day) : null), [mode.kind, day]);
  const meditation = useLiveQuery(async () => (mode.kind === "day" ? await meditationForDay(day) : null), [mode.kind, day]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const open = (tasks ?? []).filter((x) => x.status === "open");
  const done = (tasks ?? []).filter((x) => x.status === "done");

  async function forward(task: Task) {
    if (await moveTask(task.id, target)) return null;
    const placed = await moveToNextFreeDay(task.id, addDays(target, 1));
    return placed ? `„${task.title}“: ${targetLabel} ist voll – liegt jetzt am ${formatDayShort(placed)}.` : `„${task.title}“: kein freier Tag gefunden.`;
  }

  async function forwardAll() {
    const notes: string[] = [];
    for (const task of open) {
      const note = await forward(task);
      if (note) notes.push(note);
    }
    setMessage(notes.length ? notes.join(" ") : null);
  }

  const training = workout ? trainingKind(workout.kind) : null;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onPointerDown={onClose}>
      <div
        role="dialog"
        aria-label="Tagesabschluss"
        onPointerDown={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl dark:bg-neutral-900"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">{mode.kind === "day" ? "Tagesabschluss" : "Offen von früheren Tagen"}</h2>
            {mode.kind === "day" && (
              <p className="text-xs text-neutral-500">
                {formatDayShort(day)} · {done.length} von {(tasks ?? []).length} erledigt
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Schliessen" className="text-xl leading-none text-neutral-500">
            ×
          </button>
        </div>

        {open.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <span className="text-4xl" aria-hidden>
              🎉
            </span>
            <p className="text-sm">{mode.kind === "day" ? "Nichts mehr offen. Schönen Feierabend!" : "Alles verteilt."}</p>
            {mode.kind === "day" && day >= t && (
              <button
                type="button"
                onClick={() => onGoTo(addDays(day, 1))}
                className="rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700"
              >
                Morgen planen →
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="text-xs text-neutral-500">Was passiert mit den offenen Aufgaben?</p>
            <ul className="flex flex-col gap-2">
              {open.map((task) => (
                <li key={task.id} className="rounded-xl border border-black/10 p-3 dark:border-white/10">
                  <div className="mb-2 text-sm font-medium [overflow-wrap:anywhere]">
                    {task.title}
                    {mode.kind === "overdue" && task.day && (
                      <span className="ml-2 text-xs font-normal text-neutral-500">{formatDayShort(task.day)}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <Action onClick={() => void toggleTask(task)}>✓ Erledigt</Action>
                    <Action
                      primary
                      onClick={async () => {
                        setMessage(await forward(task));
                      }}
                    >
                      → {targetLabel}
                    </Action>
                    <Action
                      onClick={async () => {
                        const placed = await moveToNextFreeDay(task.id, addDays(target, 1));
                        setMessage(placed ? `„${task.title}“ liegt jetzt am ${formatDayShort(placed)}.` : "Kein freier Tag gefunden.");
                      }}
                    >
                      Nächster freier Tag
                    </Action>
                    <Action onClick={() => void moveTask(task.id, null)}>Backlog</Action>
                  </div>
                </li>
              ))}
            </ul>
            {open.length > 1 && (
              <button
                type="button"
                onClick={() => void forwardAll()}
                className="self-start rounded-lg border border-orange-500 px-3 py-1.5 text-sm font-medium text-orange-700 hover:bg-orange-500/10 dark:text-orange-400"
              >
                Alle → {targetLabel}
              </button>
            )}
          </>
        )}
        {message && <p className="text-sm text-orange-700 dark:text-orange-400">{message}</p>}

        {mode.kind === "day" && canCheckOff(day) && ((workout && !workout.done && training) || !meditation?.done) && (
          <div className="flex flex-col gap-2 border-t border-black/10 pt-3 text-sm dark:border-white/10">
            {workout && !workout.done && training && (
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  onChange={(e) => void updateWorkout(workout.id, { done: e.target.checked })}
                  className="h-5 w-5 accent-green-600"
                />
                <span aria-hidden>{workoutEmoji(workout!)}</span> {training.label} gemacht?
              </label>
            )}
            {!meditation?.done && (
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  onChange={(e) => void setMeditation(day, e.target.checked)}
                  className="h-5 w-5 accent-green-600"
                />
                <span aria-hidden>🪷</span> Meditiert?
              </label>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Action({ onClick, primary, children }: { onClick: () => void; primary?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 ${
        primary
          ? "border-orange-500 bg-orange-500/10 font-medium text-orange-700 hover:bg-orange-500/20 dark:text-orange-400"
          : "border-neutral-300 text-neutral-600 hover:border-orange-500 dark:border-neutral-700 dark:text-neutral-300"
      }`}
    >
      {children}
    </button>
  );
}
