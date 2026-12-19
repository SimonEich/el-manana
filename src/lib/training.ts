import type { Exercise, ExerciseUnit } from "./db";

/**
 * Trainingsarten mit Emoji und Standard-Übungen.
 * Die Übungen sind nur ein Vorschlag – in der Detailansicht lassen sie sich ändern.
 * Wird auch vom KI-Connector verwendet (keine Browser-Abhängigkeiten).
 */

export interface TrainingKind {
  key: string;
  label: string;
  emoji: string;
  exercises: { name: string; unit: ExerciseUnit }[];
}

const reps = (name: string) => ({ name, unit: "reps" as const });
const min = (name: string) => ({ name, unit: "min" as const });

export const TRAINING_KINDS: TrainingKind[] = [
  { key: "joggen", label: "Joggen", emoji: "🏃", exercises: [min("Laufen")] },
  { key: "ruecken", label: "Rücken", emoji: "🦍", exercises: [reps("Klimmzüge"), reps("Rudern"), reps("Latzug"), reps("Hyperextensions")] },
  { key: "brust", label: "Brust", emoji: "🏋️", exercises: [reps("Bankdrücken"), reps("Liegestütze"), reps("Schrägbankdrücken"), reps("Butterfly")] },
  { key: "beine", label: "Beine", emoji: "🦵", exercises: [reps("Kniebeugen"), reps("Ausfallschritte"), reps("Beinpresse"), reps("Wadenheben")] },
  { key: "schultern", label: "Schultern", emoji: "🙌", exercises: [reps("Schulterdrücken"), reps("Seitheben"), reps("Face Pulls")] },
  { key: "arme", label: "Arme", emoji: "💪", exercises: [reps("Bizeps-Curls"), reps("Trizeps-Dips"), reps("Hammer-Curls")] },
  { key: "bauch", label: "Bauch", emoji: "🔥", exercises: [min("Plank"), reps("Crunches"), reps("Beinheben")] },
  { key: "ganzkoerper", label: "Ganzkörper", emoji: "🤸", exercises: [reps("Burpees"), reps("Kniebeugen"), reps("Liegestütze"), min("Plank")] },
  { key: "velo", label: "Velo", emoji: "🚴", exercises: [min("Velofahren")] },
  { key: "schwimmen", label: "Schwimmen", emoji: "🏊", exercises: [min("Schwimmen")] },
  { key: "yoga", label: "Yoga / Dehnen", emoji: "🧘", exercises: [min("Yoga")] },
  { key: "ruhetag", label: "Ruhetag", emoji: "😴", exercises: [] },
];

const BY_KEY = new Map(TRAINING_KINDS.map((k) => [k.key, k]));

/** Bekannte Art oder eine eigene (frei benannte) mit neutralem Emoji. */
export function trainingKind(key: string): TrainingKind {
  return BY_KEY.get(key) ?? { key, label: key, emoji: "🏅", exercises: [] };
}

/** Findet eine Art auch über ihren Namen („Rücken“, „ruecken“, „Joggen“ …). */
export function findTrainingKind(nameOrKey: string): TrainingKind | undefined {
  const n = nameOrKey.trim().toLowerCase();
  return TRAINING_KINDS.find((k) => k.key === n || k.label.toLowerCase() === n);
}

export function defaultExercises(key: string): Exercise[] {
  return trainingKind(key).exercises.map((e) => ({ ...e, value: null }));
}

export const unitLabel = (unit: ExerciseUnit) => (unit === "reps" ? "Wdh." : "Min.");

/** Emoji eines Trainings: eigenes, sonst das der Art. */
export function workoutEmoji(w: { kind: string; emoji?: string | null }): string {
  return w.emoji || trainingKind(w.kind).emoji;
}
