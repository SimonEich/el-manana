import Dexie, { type EntityTable } from "dexie";
import type { Link } from "./links";

/**
 * Lokale Datenbank (IndexedDB). Die UI liest und schreibt nur hier;
 * src/lib/sync.ts gleicht im Hintergrund mit Supabase ab.
 *
 * Jede synchronisierte Zeile hat:
 *   updated_at  Änderungszeit auf dem Gerät (Last-Write-Wins)
 *   deleted_at  Soft Delete
 *   dirty       1 = lokal geändert, noch nicht hochgeladen
 */

export type TaskStatus = "open" | "done";
export type TaskSize = "S" | "M" | "L";

interface SyncFields {
  id: string;
  user_id: string;
  updated_at: string;
  deleted_at: string | null;
  dirty: 0 | 1;
}

export interface Topic extends SyncFields {
  name: string;
  color: string | null;
}

export interface Task extends SyncFields {
  title: string;
  status: TaskStatus;
  size: TaskSize | null;
  size_source: "user" | "ai" | null;
  /** YYYY-MM-DD, null = Backlog */
  day: string | null;
  /** 1–3, null = Backlog */
  slot: number | null;
  origin_day: string | null;
  position: number;
  project_id?: string | null;
  /** Meilenstein im selben Projekt; ein gelöschter Meilenstein zählt wie keiner */
  milestone_id?: string | null;
  /** dieselben Themen wie bei den Notizen */
  topic_id?: string | null;
  /** YYYY-MM-DD, bis wann die Aufgabe erledigt sein muss */
  deadline?: string | null;
  links?: Link[] | null;
}

export interface Note extends SyncFields {
  day: string;
  topic_id: string | null;
  content: string;
  position: number;
  /** gesetzt = archiviert (Notizen werden nicht gelöscht) */
  archived_at?: string | null;
  project_id?: string | null;
  milestone_id?: string | null;
  links?: Link[] | null;
}

export interface NoteImage extends SyncFields {
  note_id: string;
  storage_path: string;
}

export type ExerciseUnit = "reps" | "min";

export interface Exercise {
  name: string;
  unit: ExerciseUnit;
  /** geschaffte Wiederholungen bzw. Minuten – freiwillig */
  value: number | null;
  /** Gewicht in kg – freiwillig (fehlt bei älteren Einträgen) */
  weight?: number | null;
}

/** Training eines Tages (z. B. Rücken, Joggen). */
export interface Workout extends SyncFields {
  day: string;
  /** Schlüssel aus src/lib/training.ts oder eigener Name */
  kind: string;
  done: boolean;
  exercises: Exercise[];
  note: string | null;
  /** stammt aus dem Wochenplan (wird bei Planänderung angepasst) */
  from_plan?: boolean;
  /** eigenes Emoji (sonst das der Trainingsart) */
  emoji?: string | null;
}

/** Meditation eines Tages. */
export interface Meditation extends SyncFields {
  day: string;
  done: boolean;
  /** meditierte Minuten (vom Timer oder leer) */
  minutes: number | null;
}

/** Aufenthaltsland eines Tages. */
export interface Location extends SyncFields {
  day: string;
  /** ISO-Ländercode, z. B. "CH" */
  country: string;
}

export interface Project extends SyncFields {
  name: string;
  emoji: string;
  note: string | null;
  archived_at: string | null;
}

export type ProjectItemKind = "milestone" | "event";

/** Meilenstein oder Termin eines Projekts. */
export interface ProjectItem extends SyncFields {
  project_id: string;
  kind: ProjectItemKind;
  title: string;
  day: string;
  /** HH:MM, nur bei Terminen */
  time: string | null;
  done: boolean;
}

/** Einstellung als Schlüssel/Wert (z. B. training_plan, calendars). */
export interface Setting extends SyncFields {
  key: string;
  value: unknown;
}

/** Bilddaten lokal, damit Bilder offline angezeigt und später hochgeladen werden können. */
export interface ImageBlob {
  id: string;
  blob: Blob;
  uploaded: 0 | 1;
}

export interface Meta {
  key: string;
  value: string;
}

export const SYNC_TABLES = ["topics", "tasks", "notes", "note_images", "workouts", "meditations", "locations", "user_settings", "projects", "project_items"] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

export const db = new Dexie("el-manana") as Dexie & {
  topics: EntityTable<Topic, "id">;
  tasks: EntityTable<Task, "id">;
  notes: EntityTable<Note, "id">;
  note_images: EntityTable<NoteImage, "id">;
  workouts: EntityTable<Workout, "id">;
  meditations: EntityTable<Meditation, "id">;
  locations: EntityTable<Location, "id">;
  user_settings: EntityTable<Setting, "id">;
  projects: EntityTable<Project, "id">;
  project_items: EntityTable<ProjectItem, "id">;
  image_blobs: EntityTable<ImageBlob, "id">;
  meta: EntityTable<Meta, "key">;
};

db.version(1).stores({
  topics: "id, user_id, dirty",
  tasks: "id, user_id, day, [user_id+day], dirty",
  notes: "id, user_id, day, topic_id, [user_id+day], dirty",
  note_images: "id, note_id, dirty",
  image_blobs: "id, uploaded",
  meta: "key",
});

db.version(2).stores({
  workouts: "id, user_id, day, [user_id+day], dirty",
});

db.version(3).stores({
  meditations: "id, user_id, day, [user_id+day], dirty",
});

db.version(4).stores({
  locations: "id, user_id, day, [user_id+day], dirty",
});

db.version(5).stores({
  user_settings: "id, user_id, key, dirty",
});

db.version(6).stores({
  tasks: "id, user_id, day, [user_id+day], dirty, project_id",
  notes: "id, user_id, day, topic_id, [user_id+day], dirty, project_id",
  projects: "id, user_id, dirty",
  project_items: "id, user_id, project_id, day, [user_id+day], dirty",
});

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

/**
 * Immer gleiche UUID für denselben Text (z. B. Nutzer + Tag).
 * So legen zwei Geräte für denselben Plan-Tag dieselbe Zeile an statt zwei.
 */
export async function stableId(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  hash[6] = (hash[6] & 0x0f) | 0x50; // Version 5
  hash[8] = (hash[8] & 0x3f) | 0x80; // Variante
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
