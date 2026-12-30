"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import type { Exercise, Workout } from "@/lib/db";
import { formatDayLong, isoWeekday, WEEKDAY_NAMES, WEEKDAY_SHORT } from "@/lib/dates";
import {
  canCheckOff,
  chooseWorkout,
  deleteCustomTraining,
  getCustomTrainings,
  getTrainingEmojis,
  getTrainingPlan,
  moveExercise,
  removeWorkout,
  saveCustomTraining,
  setExercises,
  setPlanDay,
  setTrainingEmoji,
  updateWorkout,
  workoutForDay,
} from "@/lib/repo";
import { findTrainingKind, sameExercises, TRAINING_KINDS, trainingKind, unitLabel, workoutEmoji, type CustomTraining } from "@/lib/training";
import EmojiPicker from "./EmojiPicker";
import SortableList, { type DragProps } from "./SortableList";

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
  const saved = useLiveQuery(() => getCustomTrainings(), []);
  const emojis = useLiveQuery(() => getTrainingEmojis(), []);
  const [editing, setEditing] = useState<CustomTraining | "new" | null>(null);

  if (editing) {
    const training = editing === "new" ? null : editing;
    return (
      <TrainingEditor
        training={training}
        emoji={training ? (emojis?.[training.name] ?? null) : null}
        onClose={() => setEditing(null)}
        onSaved={(name) => {
          setEditing(null);
          if (!training) onPick(name); // neu angelegt: gleich für diesen Tag wählen
        }}
      />
    );
  }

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
      <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Eigene Trainings</h2>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {(saved ?? []).map((t) => (
          <div key={t.name} className="relative">
            <button
              type="button"
              onClick={() => onPick(t.name)}
              className={`flex h-full w-full flex-col items-center gap-1 rounded-xl border px-2 py-3 text-sm transition-colors hover:border-orange-500 hover:bg-orange-500/10 ${
                current === t.name ? "border-orange-500 bg-orange-500/10" : "border-neutral-200 dark:border-neutral-800"
              }`}
            >
              <span className="emoji text-3xl" aria-hidden>
                {emojis?.[t.name] ?? trainingKind(t.name).emoji}
              </span>
              <span className="w-full break-words text-center">{t.name}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditing(t)}
              aria-label={`${t.name} bearbeiten`}
              title="Bearbeiten oder löschen"
              className="absolute right-0 top-0 flex h-9 w-9 items-center justify-center rounded-lg text-sm hover:bg-neutral-200 dark:hover:bg-neutral-800"
            >
              ✏️
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-neutral-400 px-2 py-3 text-sm text-neutral-500 transition-colors hover:border-orange-500 hover:text-orange-500 dark:border-neutral-600"
        >
          <span className="text-3xl font-light leading-9" aria-hidden>
            +
          </span>
          Neues Training
        </button>
      </div>
      {onCancel && (
        <button type="button" onClick={onCancel} className="self-start text-sm text-neutral-500 underline">
          Abbrechen
        </button>
      )}
    </section>
  );
}

/** Eigenes Training anlegen, bearbeiten oder löschen. */
function TrainingEditor({
  training,
  emoji: initialEmoji,
  onClose,
  onSaved,
}: {
  training: CustomTraining | null;
  emoji: string | null;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const [name, setName] = useState(training?.name ?? "");
  const [emoji, setEmoji] = useState(initialEmoji);
  // Eigene IDs, damit die Eingabefelder beim Umbenennen und Verschieben erhalten bleiben
  const [items, setItems] = useState(() => (training?.exercises ?? []).map((e) => ({ ...e, id: crypto.randomUUID() })));
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const withDraft = () => (draft.trim() ? [...items, { id: crypto.randomUUID(), name: draft.trim(), unit: "reps" as const, value: null }] : items);

  function addDraft() {
    setItems(withDraft());
    setDraft("");
  }

  async function save() {
    const exercises = withDraft()
      .map((e) => ({ name: e.name.trim(), unit: e.unit, value: null }))
      .filter((e) => e.name);
    const problem = await saveCustomTraining(training?.name ?? null, { name, emoji, exercises });
    if (problem) setError(problem);
    else onSaved(name.trim());
  }

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">{training ? "Training bearbeiten" : "Neues Training"}</h2>
      <div className="flex items-center gap-3">
        <EmojiPicker value={emoji ?? trainingKind(name).emoji} set="sport" size="text-4xl" label="Emoji für dieses Training wählen" onChange={setEmoji} />
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          autoFocus={!training}
          placeholder="Name, z. B. Klettern"
          aria-label="Name des Trainings"
          maxLength={60}
          className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-transparent px-3 py-2 outline-none focus:border-orange-500 dark:border-neutral-700"
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div>
        <h3 className="mb-2 text-sm font-medium text-neutral-500">Übungen</h3>
        <SortableList
          items={items}
          onMove={(from, to) =>
            setItems((list) => {
              const next = [...list];
              const [moved] = next.splice(from, 1);
              next.splice(to, 0, moved);
              return next;
            })
          }
          renderRow={(ex, i, drag) => {
            const id = items[i].id;
            return (
              <li
                key={id}
                style={drag.style}
                className={`flex items-center gap-2 rounded-xl border bg-white px-2 py-2 dark:bg-neutral-950 ${
                  drag.dragging ? "border-orange-500 shadow-lg" : "border-neutral-200 dark:border-neutral-800"
                }`}
              >
                <button
                  type="button"
                  {...drag.handle}
                  aria-label={`${ex.name} verschieben`}
                  title="Ziehen zum Verschieben"
                  className="cursor-grab touch-none select-none px-1 text-lg leading-none text-neutral-400 active:cursor-grabbing"
                >
                  ⋮⋮
                </button>
                <input
                  value={ex.name}
                  onChange={(e) => setItems((list) => list.map((x) => (x.id === id ? { ...x, name: e.target.value } : x)))}
                  aria-label="Name der Übung"
                  maxLength={80}
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => setItems((list) => list.map((x) => (x.id === id ? { ...x, unit: x.unit === "reps" ? "min" : "reps" } : x)))}
                  title="Zwischen Wiederholungen und Minuten wechseln"
                  className="w-12 rounded-md px-1 py-1 text-xs text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                >
                  {unitLabel(ex.unit)}
                </button>
                <button
                  type="button"
                  onClick={() => setItems((list) => list.filter((x) => x.id !== id))}
                  aria-label={`${ex.name} entfernen`}
                  className="px-1 text-lg leading-none text-neutral-400 hover:text-red-600"
                >
                  ×
                </button>
              </li>
            );
          }}
        />
        <div className="mt-2 flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addDraft();
            }}
            placeholder="Übung hinzufügen"
            aria-label="Übung hinzufügen"
            maxLength={80}
            className="min-w-0 flex-1 rounded-lg border border-dashed border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
          />
          <button
            type="button"
            onClick={addDraft}
            disabled={!draft.trim()}
            className="rounded-lg px-3 py-2 text-sm font-medium text-orange-700 hover:bg-orange-500/10 disabled:opacity-40 dark:text-orange-400"
          >
            + Hinzufügen
          </button>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!name.trim()}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
        >
          {training ? "Speichern" : "Speichern und wählen"}
        </button>
        <button type="button" onClick={onClose} className="text-sm text-neutral-500 underline">
          Abbrechen
        </button>
        {training && (
          <button
            type="button"
            onClick={async () => {
              if (!confirm(`„${training.name}“ löschen? Bereits eingetragene Tage und der Wochenplan bleiben erhalten.`)) return;
              await deleteCustomTraining(training.name);
              onClose();
            }}
            className="ml-auto text-sm text-red-600 hover:underline dark:text-red-400"
          >
            Löschen
          </button>
        )}
      </div>
    </section>
  );
}

/** Bei eigenen Trainings: die Übungen dieses Tages als Vorlage sichern, wenn sie abweichen. */
function SaveAsTemplate({ workout }: { workout: Workout }) {
  const saved = useLiveQuery(() => getCustomTrainings(), []);
  if (!saved || findTrainingKind(workout.kind)) return null;
  const template = saved.find((t) => t.name === workout.kind);
  const exercises = workout.exercises ?? [];
  if (template && sameExercises(template.exercises, exercises)) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        const problem = await saveCustomTraining(template ? workout.kind : null, { name: workout.kind, emoji: workout.emoji ?? null, exercises });
        if (problem) alert(problem);
      }}
      className="mt-3 text-sm text-orange-700 underline dark:text-orange-400"
    >
      {template ? `💾 Übungen für „${workout.kind}“ übernehmen` : "💾 Training zum Wiederverwenden speichern"}
    </button>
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
            Wiederholungen, Minuten und Gewicht eintragen ist freiwillig. Reihenfolge am Griff ⋮⋮ verschieben.
          </p>
          <SortableList
            items={exercises}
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
          <SaveAsTemplate workout={workout} />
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

const numberText = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

/** Zahl ab 0 mit Komma oder Punkt; alles andere zählt als leer. */
function parseNumber(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  const num = Number(clean);
  return clean === "" || !Number.isFinite(num) || num < 0 ? null : num;
}

function NumberField({ value, onChange, onCommit, label }: { value: string; onChange: (v: string) => void; onCommit: () => void; label: string }) {
  return (
    <input
      type="text"
      inputMode="decimal"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onCommit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      placeholder="–"
      aria-label={label}
      className="w-14 rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-right text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
    />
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
  const [value, setValue] = useState(numberText(exercise.value));
  const [weight, setWeight] = useState(numberText(exercise.weight));
  const [prev, setPrev] = useState(exercise);
  // Änderungen von außen (anderes Gerät, Claude) übernehmen, sonst würde der nächste Eintrag sie überschreiben.
  if (exercise.value !== prev.value || exercise.weight !== prev.weight) {
    setPrev(exercise);
    if (exercise.value !== prev.value) setValue(numberText(exercise.value));
    if (exercise.weight !== prev.weight) setWeight(numberText(exercise.weight));
  }

  function commit(nextUnit = exercise.unit) {
    const next = { value: parseNumber(value), weight: parseNumber(weight) };
    // Ungültiges (z. B. Buchstaben) wieder aus dem Feld nehmen
    setValue(numberText(next.value));
    setWeight(numberText(next.weight));
    if (next.value === exercise.value && next.weight === (exercise.weight ?? null) && nextUnit === exercise.unit) return;
    onSave({ ...exercise, ...next, unit: nextUnit });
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
      {/* Auf schmalen Bildschirmen rutschen die Felder unter den Namen. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 flex-1 basis-32 text-sm [overflow-wrap:anywhere]">{exercise.name}</span>
        <div className="flex items-center gap-1">
          <NumberField
            value={value}
            onChange={setValue}
            onCommit={() => commit()}
            label={`${exercise.name}: ${exercise.unit === "reps" ? "Wiederholungen" : "Minuten"}`}
          />
          <button
            type="button"
            onClick={() => commit(exercise.unit === "reps" ? "min" : "reps")}
            title="Zwischen Wiederholungen und Minuten wechseln"
            className="w-10 rounded-md px-1 py-1 text-xs text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
          >
            {unitLabel(exercise.unit)}
          </button>
          {(exercise.unit === "reps" || exercise.weight != null) && (
            <>
              <NumberField value={weight} onChange={setWeight} onCommit={() => commit()} label={`${exercise.name}: Gewicht in kg`} />
              <span className="px-1 text-xs text-neutral-500">kg</span>
            </>
          )}
        </div>
      </div>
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
