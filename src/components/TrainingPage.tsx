"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import type { Exercise, Workout } from "@/lib/db";
import { formatDayLong } from "@/lib/dates";
import { canCheckOff, chooseWorkout, removeWorkout, setExercises, updateWorkout, workoutForDay } from "@/lib/repo";
import { TRAINING_KINDS, trainingKind, unitLabel } from "@/lib/training";

/** Button auf der Tagesseite: leer = Training wählen, sonst Emoji; grün, wenn erledigt. */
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
          : kind
            ? "border-orange-500 bg-orange-500/10 hover:bg-orange-500/20"
            : "border-dashed border-neutral-400 text-neutral-400 hover:border-orange-500 hover:text-orange-500 dark:border-neutral-600"
      }`}
    >
      {kind ? (
        <span aria-hidden>{kind.emoji}</span>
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
    </div>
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
            <span className="text-3xl" aria-hidden>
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
        <span className="text-5xl" aria-hidden>
          {kind.emoji}
        </span>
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

      {/* Übungen */}
      {workout.kind !== "ruhetag" && (
        <section>
          <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-neutral-500">Übungen</h2>
          <p className="mb-3 text-xs text-neutral-500">Wiederholungen oder Minuten eintragen ist freiwillig.</p>
          <ul className="flex flex-col gap-2">
            {exercises.map((ex, i) => (
              <ExerciseRow
                key={`${workout.id}-${i}-${ex.name}`}
                exercise={ex}
                onSave={(next) => saveExercise(i, next)}
                onRemove={() => setExercises(workout.id, exercises.filter((_, j) => j !== i))}
              />
            ))}
          </ul>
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

function ExerciseRow({
  exercise,
  onSave,
  onRemove,
}: {
  exercise: Exercise;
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
    <li className="flex items-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 dark:border-neutral-800">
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
