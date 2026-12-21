"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { Exercise, Workout } from "@/lib/db";
import { formatDayLong, isoWeekday, WEEKDAY_NAMES, WEEKDAY_SHORT } from "@/lib/dates";
import {
  canCheckOff,
  chooseWorkout,
  getTrainingPlan,
  moveExercise,
  removeWorkout,
  setExercises,
  setPlanDay,
  setTrainingEmoji,
  updateWorkout,
  workoutForDay,
} from "@/lib/repo";
import { TRAINING_KINDS, trainingKind, unitLabel, workoutEmoji } from "@/lib/training";
import EmojiPicker from "./EmojiPicker";

/** Button auf der Tagesseite: leer = Training wählen, sonst Emoji (ausgegraut bis abgehakt); grün, wenn erledigt. */
export function TrainingButton({ day, onOpen }: { day: string; onOpen: () => void }) {
  const workout = useLiveQuery(() => workoutForDay(day), [day]);
  const kind = workout ? trainingKind(workout.kind) : null;
  const done = Boolean(workout?.done);

  return (
    <button
      type="button"
      onClick={onOpen}
      title={kind ? `${kind.label}${done ? " – erledigt" : ""}` : "Training wählen"}
      aria-label={kind ? `Training: ${kind.label}${done ? ", erledigt" : ""}` : "Training wählen"}
      className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 text-2xl transition-colors ${
        done
          ? "border-green-500 bg-green-500/20"
          : // Geplant, aber noch nicht abgehakt: ausgegraut wie die Meditation.
            "border-dashed border-neutral-400 text-neutral-400 hover:border-orange-500 hover:text-orange-500 dark:border-neutral-600"
      }`}
    >
      {kind ? (
        <span aria-hidden className={done ? "emoji" : "opacity-60 grayscale"}>{workout ? workoutEmoji(workout) : kind.emoji}</span>
      ) : (
        <span aria-hidden className="text-xl font-light">
          +
        </span>
      )}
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

/** Eigene Seite für das Training eines Tages: Auswahl bzw. Detailansicht mit Übungen. */
export default function TrainingPage({ day, onBack }: { day: string; onBack: () => void }) {
  const workout = useLiveQuery(async () => (await workoutForDay(day)) ?? null, [day]);
  const [choosing, setChoosing] = useState(false);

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
          <div className="text-lg font-semibold">Training</div>
          <div className="text-xs text-neutral-500">{formatDayLong(day)}</div>
        </div>
        <div className="w-[84px]" />
      </header>

      {workout === undefined ? null : !workout || choosing ? (
        <KindPicker
          current={workout?.kind}
          onPick={async (kind) => {
            await chooseWorkout(day, kind);
            setChoosing(false);
          }}
          onCancel={workout ? () => setChoosing(false) : undefined}
        />
      ) : (
        <WorkoutDetail workout={workout} onChange={() => setChoosing(true)} onRemoved={onBack} />
      )}
      <WeekPlan />
    </div>
  );
}

/** Übersicht des Wochenplans (wiederkehrende Trainings) mit Entfernen pro Wochentag. */
function WeekPlan() {
  const plan = useLiveQuery(() => getTrainingPlan(), []);
  if (!plan || Object.keys(plan).length === 0) return null;
  return (
    <section className="rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-neutral-500">🔁 Wochenplan</h2>
      <p className="mb-3 text-xs text-neutral-500">Wird automatisch für die nächsten 12 Wochen eingetragen.</p>
      <ul className="grid grid-cols-7 gap-1 text-center text-xs">
        {WEEKDAY_SHORT.map((label, i) => {
          const entry = plan[String(i + 1)];
          const kind = entry ? trainingKind(entry.kind) : null;
          return (
            <li key={label} className="flex flex-col items-center gap-1">
              <span className="text-neutral-500">{label}</span>
              <span
                className={`flex h-10 w-full items-center justify-center rounded-lg text-xl ${
                  kind ? "bg-orange-500/10" : "border border-dashed border-neutral-300 dark:border-neutral-700"
                }`}
                title={kind?.label}
              >
                <span className="emoji">{entry ? entry.emoji || kind?.emoji : ""}</span>
              </span>
              {kind && (
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`${kind.label} am ${WEEKDAY_NAMES[i]} nicht mehr wiederholen?`)) void setPlanDay(i + 1, null);
                  }}
                  aria-label={`${WEEKDAY_NAMES[i]} aus dem Plan entfernen`}
                  className="text-neutral-400 hover:text-red-600"
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Schalter „Jeden Montag wiederholen“ für das Training des Tages. */
function RepeatToggle({ workout }: { workout: Workout }) {
  const plan = useLiveQuery(() => getTrainingPlan(), []);
  if (!plan) return null;
  const wd = isoWeekday(workout.day);
  const entry = plan[String(wd)];
  const active = entry?.kind === workout.kind;
  const other = entry && !active ? trainingKind(entry.kind) : null;
  const names = (list: Exercise[]) => JSON.stringify(list.map((e) => [e.name, e.unit]));
  const exercisesDiffer = active && names(entry.exercises) !== names(workout.exercises ?? []);

  return (
    <section className="flex flex-col gap-1">
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) =>
            void setPlanDay(wd, e.target.checked ? { kind: workout.kind, emoji: workout.emoji ?? null, exercises: workout.exercises ?? [] } : null, workout.day)
          }
          className="h-5 w-5 accent-orange-600"
        />
        🔁 Jeden {WEEKDAY_NAMES[wd - 1]} wiederholen
      </label>
      {other && (
        <p className="pl-7 text-xs text-neutral-500">
          Im Wochenplan steht am {WEEKDAY_NAMES[wd - 1]} {other.emoji} {other.label}. Anhaken ersetzt das.
        </p>
      )}
      {exercisesDiffer && (
        <button
          type="button"
          onClick={() => void setPlanDay(wd, { kind: workout.kind, emoji: workout.emoji ?? null, exercises: workout.exercises ?? [] }, workout.day)}
          className="self-start pl-7 text-xs text-orange-700 underline dark:text-orange-400"
        >
          Übungen dieses Tages in den Plan übernehmen
        </button>
      )}
    </section>
  );
}

function KindPicker({
  current,
  onPick,
  onCancel,
}: {
  current?: string;
  onPick: (kind: string) => void;
  onCancel?: () => void;
}) {
  const [custom, setCustom] = useState("");

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Was trainierst du?</h2>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {TRAINING_KINDS.map((k) => (
          <button
            key={k.key}
            type="button"
            onClick={() => onPick(k.key)}
            className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-3 text-sm transition-colors hover:border-orange-500 hover:bg-orange-500/10 ${
              current === k.key ? "border-orange-500 bg-orange-500/10" : "border-neutral-200 dark:border-neutral-800"
            }`}
          >
            <span className="emoji text-3xl" aria-hidden>
              {k.emoji}
            </span>
            {k.label}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) onPick(custom.trim());
        }}
      >
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Eigenes Training, z. B. Klettern"
          maxLength={60}
          className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
        />
        <button
          type="submit"
          disabled={!custom.trim()}
          className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
        >
          Wählen
        </button>
      </form>
      {onCancel && (
        <button type="button" onClick={onCancel} className="self-start text-sm text-neutral-500 underline">
          Abbrechen
        </button>
      )}
    </section>
  );
}

function WorkoutDetail({ workout, onChange, onRemoved }: { workout: Workout; onChange: () => void; onRemoved: () => void }) {
  const kind = trainingKind(workout.kind);
  const exercises = workout.exercises ?? [];

  const saveExercise = (index: number, next: Exercise) =>
    setExercises(
      workout.id,
      exercises.map((e, i) => (i === index ? next : e)),
    );

  return (
    <div className="flex flex-col gap-6">
      {/* Art und Erledigt */}
      <section
        className={`flex items-center gap-4 rounded-2xl border-2 p-4 transition-colors ${
          workout.done ? "border-green-500 bg-green-500/10" : "border-neutral-200 dark:border-neutral-800"
        }`}
      >
        <EmojiPicker
          value={workoutEmoji(workout)}
          set="sport"
          size="text-5xl"
          label="Emoji für dieses Training wählen"
          onChange={(e) => void setTrainingEmoji(workout, e)}
          onReset={workout.emoji ? () => void setTrainingEmoji(workout, null) : undefined}
        />
        <div className="min-w-0 flex-1">
          <div className="text-xl font-semibold">{kind.label}</div>
          <button type="button" onClick={onChange} className="text-sm text-neutral-500 underline hover:text-neutral-800 dark:hover:text-neutral-200">
            Training wechseln
          </button>
        </div>
        <label
          className="flex cursor-pointer flex-col items-center gap-1 text-xs text-neutral-500"
          title={canCheckOff(workout.day) ? undefined : "Abhaken geht erst an dem Tag selbst."}
        >
          <input
            type="checkbox"
            checked={workout.done}
            disabled={!canCheckOff(workout.day)}
            onChange={(e) => void updateWorkout(workout.id, { done: e.target.checked })}
            className="h-8 w-8 cursor-pointer accent-green-600 disabled:cursor-not-allowed disabled:opacity-40"
          />
          {workout.done ? "Erledigt" : canCheckOff(workout.day) ? "Gemacht?" : "Geplant"}
        </label>
      </section>

      <RepeatToggle workout={workout} />

      {/* Übungen */}
      {workout.kind !== "ruhetag" && (
        <section>
          <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-neutral-500">Übungen</h2>
          <p className="mb-3 text-xs text-neutral-500">
            Wiederholungen oder Minuten eintragen ist freiwillig. Reihenfolge am Griff ⋮⋮ verschieben.
          </p>
          <SortableExercises
            exercises={exercises}
            onMove={(from, to) => moveExercise(workout.id, from, to)}
            renderRow={(ex, i, drag) => (
              <ExerciseRow
                // Stabiler Schlüssel (Name + Vorkommen): Zeile bleibt beim Speichern und Verschieben dieselbe
                key={`${workout.id}-${ex.name}-${exercises.slice(0, i).filter((e) => e.name === ex.name).length}`}
                exercise={ex}
                drag={drag}
                onSave={(next) => saveExercise(i, next)}
                onRemove={() => setExercises(workout.id, exercises.filter((_, j) => j !== i))}
              />
            )}
          />
          <AddExercise onAdd={(name) => setExercises(workout.id, [...exercises, { name, unit: "reps", value: null }])} />
        </section>
      )}

      {/* Notiz */}
      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">Notiz</h2>
        <NoteField workout={workout} />
      </section>

      <button
        type="button"
        onClick={async () => {
          if (!confirm("Training für diesen Tag entfernen?")) return;
          await removeWorkout(workout.id);
          onRemoved();
        }}
        className="self-start text-sm text-neutral-500 hover:text-red-600"
      >
        Training entfernen
      </button>
    </div>
  );
}

interface DragProps {
  style: CSSProperties;
  dragging: boolean;
  handle: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  };
}

/**
 * Liste mit Drag & Drop über Pointer-Events (Maus und Touch).
 * Die gezogene Zeile folgt dem Finger, die anderen rücken nach; beim Loslassen wird gespeichert.
 */
function SortableExercises({
  exercises,
  onMove,
  renderRow,
}: {
  exercises: Exercise[];
  onMove: (from: number, to: number) => void;
  renderRow: (ex: Exercise, index: number, drag: DragProps) => React.ReactNode;
}) {
  const [drag, setDrag] = useState<{ index: number; startY: number; dy: number; mids: number[]; step: number } | null>(null);

  // Zielposition: wie viele Zeilenmitten liegen über der Mitte der gezogenen Zeile
  const target = (() => {
    if (!drag) return -1;
    const center = drag.mids[drag.index] + drag.dy;
    let t = 0;
    drag.mids.forEach((mid, i) => {
      if (i !== drag.index && mid < center) t++;
    });
    return t;
  })();

  function start(index: number, e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0) return;
    const list = e.currentTarget.closest("ul");
    if (!list) return;
    const rects = [...list.children].map((el) => el.getBoundingClientRect());
    if (rects.length !== exercises.length) return;
    const mids = rects.map((r) => r.top + r.height / 2);
    const step = rects.length > 1 ? rects[1].top - rects[0].top : rects[0].height + 8;
    e.currentTarget.setPointerCapture(e.pointerId);
    (document.activeElement as HTMLElement | null)?.blur?.(); // offene Eingabe vorher speichern
    setDrag({ index, startY: e.clientY, dy: 0, mids, step });
  }

  function move(e: ReactPointerEvent<HTMLElement>) {
    if (!drag) return;
    setDrag({ ...drag, dy: e.clientY - drag.startY });
  }

  function end() {
    if (!drag) return;
    const from = drag.index;
    const to = target;
    setDrag(null);
    if (to >= 0 && to !== from) onMove(from, to);
  }

  return (
    <ul className="flex flex-col gap-2">
      {exercises.map((ex, i) => {
        let shift = 0;
        if (drag && i !== drag.index) {
          if (drag.index < i && i <= target) shift = -drag.step;
          if (target <= i && i < drag.index) shift = drag.step;
        }
        const dragging = drag?.index === i;
        return renderRow(ex, i, {
          dragging,
          style: {
            transform: dragging ? `translateY(${drag!.dy}px)` : shift ? `translateY(${shift}px)` : undefined,
            transition: dragging ? "none" : "transform 150ms ease",
            position: "relative",
            zIndex: dragging ? 10 : undefined,
          },
          handle: { onPointerDown: (e) => start(i, e), onPointerMove: move, onPointerUp: end, onPointerCancel: () => setDrag(null) },
        });
      })}
    </ul>
  );
}

function ExerciseRow({
  exercise,
  drag,
  onSave,
  onRemove,
}: {
  exercise: Exercise;
  drag: DragProps;
  onSave: (next: Exercise) => void;
  onRemove: () => void;
}) {
  const [value, setValue] = useState(exercise.value === null ? "" : String(exercise.value));

  function commit(nextUnit = exercise.unit) {
    const trimmed = value.trim().replace(",", ".");
    const num = trimmed === "" ? null : Number(trimmed);
    const clean = num === null || !Number.isFinite(num) || num < 0 ? null : num;
    if (clean === exercise.value && nextUnit === exercise.unit) return;
    onSave({ ...exercise, value: clean, unit: nextUnit });
  }

  return (
    <li
      style={drag.style}
      className={`flex items-center gap-2 rounded-xl border px-2 py-2 ${
        drag.dragging
          ? "border-orange-500 bg-white shadow-lg dark:bg-neutral-900"
          : "border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950"
      }`}
    >
      <button
        type="button"
        {...drag.handle}
        aria-label={`${exercise.name} verschieben`}
        title="Ziehen zum Verschieben"
        className="cursor-grab touch-none select-none px-1 text-lg leading-none text-neutral-400 hover:text-neutral-700 active:cursor-grabbing dark:hover:text-neutral-200"
      >
        ⋮⋮
      </button>
      <span className="min-w-0 flex-1 text-sm">{exercise.name}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        placeholder="–"
        aria-label={`${exercise.name}: ${exercise.unit === "reps" ? "Wiederholungen" : "Minuten"}`}
        className="w-16 rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-right text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
      />
      <button
        type="button"
        onClick={() => commit(exercise.unit === "reps" ? "min" : "reps")}
        title="Zwischen Wiederholungen und Minuten wechseln"
        className="w-12 rounded-md px-1 py-1 text-xs text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
      >
        {unitLabel(exercise.unit)}
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${exercise.name} entfernen`}
        className="px-1 text-lg leading-none text-neutral-400 hover:text-red-600"
      >
        ×
      </button>
    </li>
  );
}

function AddExercise({ onAdd }: { onAdd: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onAdd(name.trim());
        setName("");
      }}
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Übung hinzufügen"
        maxLength={80}
        className="min-w-0 flex-1 rounded-lg border border-dashed border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
      />
      <button
        type="submit"
        disabled={!name.trim()}
        className="rounded-lg px-3 py-2 text-sm font-medium text-orange-700 hover:bg-orange-500/10 disabled:opacity-40 dark:text-orange-400"
      >
        + Hinzufügen
      </button>
    </form>
  );
}

function NoteField({ workout }: { workout: Workout }) {
  const [text, setText] = useState(workout.note ?? "");
  return (
    <textarea
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const next = text.trim() || null;
        if (next !== (workout.note ?? null)) void updateWorkout(workout.id, { note: next });
      }}
      rows={2}
      placeholder="z. B. 5 km, lockeres Tempo"
      className="w-full resize-y rounded-lg border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
    />
  );
}
