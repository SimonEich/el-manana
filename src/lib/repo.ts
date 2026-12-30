import { db, newId, nowIso, stableId, type Project, type ProjectItem, type ProjectItemKind, type Exercise, type Note, type Task, type TaskSize, type Location, type Meditation, type Topic, type Workout } from "./db";
import { addDays, isoWeekday, isWeekend, today } from "./dates";
import { CUSTOM_TRAININGS_KEY, defaultExercises, findCustomTraining, findTrainingKind, sameExercises, withoutValues, type CustomTraining } from "./training";
import { mergeLinks, splitLinks, type Link } from "./links";
import { requestSync } from "./sync";

export const MAX_TASKS_PER_DAY = 3;

let currentUserId: string | null = null;

export function setCurrentUser(userId: string | null) {
  currentUserId = userId;
}

function uid(): string {
  if (!currentUserId) throw new Error("Nicht angemeldet");
  return currentUserId;
}

function stamp() {
  return { updated_at: nowIso(), dirty: 1 as const };
}

// ---------------------------------------------------------------------------
// Aufgaben
// ---------------------------------------------------------------------------

/** Aktive Aufgaben eines Tages, sortiert nach Slot. */
export async function tasksForDay(day: string): Promise<Task[]> {
  const rows = await db.tasks.where({ user_id: uid(), day }).toArray();
  return rows.filter((t) => !t.deleted_at).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
}

async function freeSlot(day: string): Promise<number | null> {
  const used = new Set((await tasksForDay(day)).map((t) => t.slot));
  for (let s = 1; s <= MAX_TASKS_PER_DAY; s++) if (!used.has(s)) return s;
  return null;
}

/**
 * Legt eine Aufgabe an. Ist der Tag voll (3 Aufgaben), landet sie im Backlog.
 * Rückgabe: wo die Aufgabe gelandet ist.
 */
export async function addTask(title: string, day: string | null, projectId: string | null = null, milestoneId: string | null = null, topicId: string | null = null): Promise<"day" | "backlog"> {
  const { text: clean, links } = splitLinks(title); // Adressen im Titel werden zu Link-Buttons
  if (!clean) return "backlog";
  return db.transaction("rw", db.tasks, async () => {
    const slot = day ? await freeSlot(day) : null;
    const onDay = day !== null && slot !== null;
    await db.tasks.add({
      id: newId(),
      user_id: uid(),
      title: clean,
      status: "open",
      size: null,
      size_source: null,
      day: onDay ? day : null,
      slot: onDay ? slot : null,
      origin_day: onDay ? day : null,
      position: Date.now(),
      project_id: projectId,
      ...(milestoneId ? { milestone_id: milestoneId } : {}),
      ...(topicId ? { topic_id: topicId } : {}),
      ...(links.length ? { links } : {}),
      deleted_at: null,
      ...stamp(),
    });
    requestSync();
    return onDay ? "day" : "backlog";
  });
}

export async function updateTask(
  id: string,
  changes: Partial<Pick<Task, "title" | "status" | "size">>,
) {
  const extra: Partial<Task> = {};
  if ("size" in changes) extra.size_source = changes.size ? "user" : null;
  await db.tasks.update(id, { ...changes, ...extra, ...stamp() });
  requestSync();
}

/** Titel speichern; Adressen darin werden abgetrennt und als Links angehängt. */
export async function setTaskTitle(task: Task, title: string): Promise<string> {
  const { text, links } = splitLinks(title);
  if (!text) return task.title;
  await db.tasks.update(task.id, { title: text, ...(links.length ? { links: mergeLinks(task.links, links) } : {}), ...stamp() });
  requestSync();
  return text;
}

export async function setTaskLinks(id: string, links: Link[]) {
  await db.tasks.update(id, { links, ...stamp() });
  requestSync();
}

export async function setNoteLinks(id: string, links: Link[]) {
  await db.notes.update(id, { links, ...stamp() });
  requestSync();
}

export async function toggleTask(task: Task) {
  await updateTask(task.id, { status: task.status === "done" ? "open" : "done" });
}

export async function deleteTask(id: string) {
  await db.tasks.update(id, { deleted_at: nowIso(), ...stamp() });
  requestSync();
}

/**
 * Verschiebt eine Aufgabe auf einen Tag (erster freier Slot) oder ins Backlog (day = null).
 * Gibt false zurück, wenn der Zieltag schon 3 Aufgaben hat.
 */
export async function moveTask(id: string, day: string | null): Promise<boolean> {
  return db.transaction("rw", db.tasks, async () => {
    const task = await db.tasks.get(id);
    if (!task) return false;
    if (day === null) {
      await db.tasks.update(id, { day: null, slot: null, position: Date.now(), ...stamp() });
    } else {
      if (task.day === day) return true;
      const slot = await freeSlot(day);
      if (slot === null) return false;
      await db.tasks.update(id, {
        day,
        slot,
        origin_day: task.origin_day ?? day,
        ...stamp(),
      });
    }
    requestSync();
    return true;
  });
}

export async function backlogTasks(): Promise<Task[]> {
  const rows = await db.tasks.where("user_id").equals(uid()).toArray();
  return rows
    .filter((t) => !t.deleted_at && t.day === null && t.status === "open")
    .sort((a, b) => a.position - b.position);
}

export function setTaskSize(id: string, size: TaskSize | null) {
  return updateTask(id, { size });
}

// ---------------------------------------------------------------------------
// Themen
// ---------------------------------------------------------------------------

export async function allTopics(): Promise<Topic[]> {
  const rows = await db.topics.where("user_id").equals(uid()).toArray();
  return rows.filter((t) => !t.deleted_at).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/** Gibt ein vorhandenes Thema mit gleichem Namen zurück oder legt ein neues an. */
export async function ensureTopic(name: string): Promise<string | null> {
  const clean = name.trim();
  if (!clean) return null;
  const existing = (await allTopics()).find((t) => t.name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing.id;
  const id = newId();
  await db.topics.add({ id, user_id: uid(), name: clean, color: null, deleted_at: null, ...stamp() });
  requestSync();
  return id;
}

/**
 * Thema umbenennen. Gibt es den neuen Namen schon als anderes Thema,
 * werden beide zusammengeführt (Notizen und Aufgaben wandern ins bestehende Thema).
 */
export async function renameTopic(id: string, name: string): Promise<"renamed" | "merged" | "unchanged"> {
  const clean = name.trim();
  const topics = await allTopics();
  const self = topics.find((t) => t.id === id);
  if (!clean || !self || clean === self.name) return "unchanged";
  const other = topics.find((t) => t.id !== id && t.name.toLowerCase() === clean.toLowerCase());
  if (other) {
    await moveToTopic(id, other.id);
    await db.topics.update(id, { deleted_at: nowIso(), ...stamp() });
    requestSync();
    return "merged";
  }
  await db.topics.update(id, { name: clean, ...stamp() });
  requestSync();
  return "renamed";
}

/** Thema löschen. Notizen und Aufgaben bleiben erhalten und haben danach kein Thema mehr. */
export async function deleteTopic(id: string) {
  await moveToTopic(id, null);
  await db.topics.update(id, { deleted_at: nowIso(), ...stamp() });
  requestSync();
}

async function moveToTopic(fromId: string, toId: string | null) {
  const notes = await db.notes.where("user_id").equals(uid()).filter((n) => n.topic_id === fromId).toArray();
  const tasks = await db.tasks.where("user_id").equals(uid()).filter((t) => t.topic_id === fromId).toArray();
  await db.transaction("rw", db.notes, db.tasks, async () => {
    for (const n of notes) await db.notes.update(n.id, { topic_id: toId, ...stamp() });
    for (const t of tasks) await db.tasks.update(t.id, { topic_id: toId, ...stamp() });
  });
}

// ---------------------------------------------------------------------------
// Notizen
// ---------------------------------------------------------------------------

export async function notesForDay(day: string): Promise<Note[]> {
  const rows = await db.notes.where({ user_id: uid(), day }).toArray();
  return rows.filter((n) => !n.deleted_at && !n.archived_at).sort((a, b) => a.position - b.position);
}

export async function addNote(day: string, topicId: string | null = null, projectId: string | null = null, milestoneId: string | null = null): Promise<string> {
  const id = newId();
  await db.notes.add({
    id,
    user_id: uid(),
    day,
    topic_id: topicId,
    content: "",
    position: Date.now(),
    project_id: projectId,
    ...(milestoneId ? { milestone_id: milestoneId } : {}),
    deleted_at: null,
    ...stamp(),
  });
  requestSync();
  return id;
}

export async function updateNote(id: string, changes: Partial<Pick<Note, "content" | "topic_id" | "project_id" | "milestone_id">>) {
  await db.notes.update(id, { ...changes, ...stamp() });
  requestSync();
}

/** Notiz an einen anderen Tag hängen (dort ans Ende). */
export async function moveNote(id: string, day: string) {
  await db.notes.update(id, { day, position: Date.now(), ...stamp() });
  requestSync();
}

/** Notiz ins Archiv legen (Inhalt und Bilder bleiben erhalten). */
export async function archiveNote(id: string) {
  await db.notes.update(id, { archived_at: nowIso(), ...stamp() });
  requestSync();
}

export async function restoreNote(id: string) {
  await db.notes.update(id, { archived_at: null, ...stamp() });
  requestSync();
}

/** Nur für leere Notizen (ohne Text und Bilder) – alles andere wird archiviert. */
export async function deleteNote(id: string) {
  const ts = nowIso();
  await db.transaction("rw", db.notes, db.note_images, async () => {
    await db.notes.update(id, { deleted_at: ts, ...stamp() });
    await db.note_images
      .where("note_id")
      .equals(id)
      .modify({ deleted_at: ts, updated_at: ts, dirty: 1 });
  });
  requestSync();
}

// ---------------------------------------------------------------------------
// Bilder
// ---------------------------------------------------------------------------

function extensionFor(type: string): string {
  const ext = type.split("/")[1]?.replace("jpeg", "jpg");
  return ext && /^[a-z0-9]+$/.test(ext) ? ext : "png";
}

/** Speichert ein eingefügtes Bild lokal; hochgeladen wird es beim nächsten Sync. */
export async function addImage(noteId: string, file: Blob) {
  const id = newId();
  const userId = uid();
  await db.transaction("rw", db.note_images, db.image_blobs, async () => {
    await db.image_blobs.add({ id, blob: file, uploaded: 0 });
    await db.note_images.add({
      id,
      user_id: userId,
      note_id: noteId,
      storage_path: `${userId}/${id}.${extensionFor(file.type)}`,
      deleted_at: null,
      ...stamp(),
    });
  });
  requestSync();
}

export async function deleteImage(id: string) {
  await db.note_images.update(id, { deleted_at: nowIso(), ...stamp() });
  requestSync();
}

// ---------------------------------------------------------------------------
// Woche und Notizen-Übersicht
// ---------------------------------------------------------------------------

/** Aktive Aufgaben mit Tag im Bereich [from, to] (inklusive). */
export async function tasksInRange(from: string, to: string): Promise<Task[]> {
  const rows = await db.tasks.where("day").between(from, to, true, true).toArray();
  return rows.filter((t) => t.user_id === uid() && !t.deleted_at);
}

/** Aktive Notizen im Bereich [from, to] (inklusive). */
export async function notesInRange(from: string, to: string): Promise<Note[]> {
  const rows = await db.notes.where("day").between(from, to, true, true).toArray();
  return rows.filter((n) => n.user_id === uid() && !n.deleted_at && !n.archived_at);
}

export async function allNotes(): Promise<Note[]> {
  const rows = await db.notes.where("user_id").equals(uid()).toArray();
  return rows.filter((n) => !n.deleted_at && !n.archived_at);
}

export async function archivedNotes(): Promise<Note[]> {
  const rows = await db.notes.where("user_id").equals(uid()).toArray();
  return rows.filter((n) => !n.deleted_at && n.archived_at).sort((a, b) => (b.archived_at ?? "").localeCompare(a.archived_at ?? ""));
}

/**
 * Legt eine Aufgabe auf den ersten Tag ab `fromDay` (bis `toDay`) mit freiem Slot.
 * Wochenenden werden übersprungen. Rückgabe: der Tag oder null, wenn alles voll ist.
 */
export async function scheduleOnFirstFreeDay(
  id: string,
  fromDay: string,
  toDay: string,
  isWeekend: (day: string) => boolean,
  nextDay: (day: string) => string,
): Promise<string | null> {
  for (let d = fromDay; d <= toDay; d = nextDay(d)) {
    if (isWeekend(d)) continue;
    if (await moveTask(id, d)) return d;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Training (eins pro Tag)
// ---------------------------------------------------------------------------

/** Training eines Tages (bei mehreren, z. B. von zwei Geräten, das zuletzt geänderte). */
export async function workoutForDay(day: string): Promise<Workout | null> {
  const rows = (await db.workouts.where({ user_id: uid(), day }).toArray()).filter((w) => !w.deleted_at);
  rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return rows[0] ?? null;
}

/** Trainings in einem Zeitraum, je Tag eins. */
export async function workoutsBetween(from: string, to: string): Promise<Map<string, Workout>> {
  const rows = await db.workouts
    .where("[user_id+day]")
    .between([uid(), from], [uid(), to], true, true)
    .toArray();
  const byDay = new Map<string, Workout>();
  for (const w of rows) {
    if (w.deleted_at) continue;
    const prev = byDay.get(w.day);
    if (!prev || w.updated_at > prev.updated_at) byDay.set(w.day, w);
  }
  return byDay;
}

/** Training für den Tag wählen bzw. wechseln (Übungen werden auf die Vorschläge der Art gesetzt). */
export async function chooseWorkout(day: string, kind: string): Promise<Workout> {
  const existing = await workoutForDay(day);
  const emoji = (await getTrainingEmojis())[kind] ?? null;
  const saved = (await getCustomTrainings()).find((t) => t.name === kind);
  const exercises = saved ? withoutValues(saved.exercises) : defaultExercises(kind);
  const row: Workout = existing
    ? { ...existing, kind, emoji, done: false, exercises, from_plan: false, ...stamp() }
    : {
        id: newId(),
        user_id: uid(),
        day,
        kind,
        done: false,
        exercises,
        note: null,
        emoji,
        from_plan: false,
        deleted_at: null,
        ...stamp(),
      };
  await db.workouts.put(row);
  requestSync();
  return row;
}

export async function updateWorkout(
  id: string,
  patch: Partial<Pick<Workout, "done" | "exercises" | "note">>,
) {
  if (patch.done) {
    const w = await db.workouts.get(id);
    if (w && !canCheckOff(w.day)) throw new Error("Abhaken geht erst an dem Tag selbst.");
  }
  // Eigene Anpassungen an einem Plan-Tag sollen bei Planänderungen nicht überschrieben werden.
  const own = "exercises" in patch || "note" in patch ? { from_plan: false } : {};
  await db.workouts.update(id, { ...patch, ...own, ...stamp() });
  requestSync();
}

export async function setExercises(id: string, exercises: Exercise[]) {
  await updateWorkout(id, { exercises });
}

/** Übung von Position `from` nach `to` verschieben (liest den aktuellen Stand, damit nichts verloren geht). */
export async function moveExercise(id: string, from: number, to: number) {
  const w = await db.workouts.get(id);
  if (!w || from === to) return;
  const list = [...(w.exercises ?? [])];
  const [item] = list.splice(from, 1);
  if (!item) return;
  list.splice(Math.max(0, Math.min(to, list.length)), 0, item);
  await updateWorkout(id, { exercises: list });
}

export async function removeWorkout(id: string) {
  // from_plan = false merkt sich „vom Nutzer entfernt“: der Wochenplan legt den Tag nicht neu an
  await db.workouts.update(id, { deleted_at: nowIso(), from_plan: false, ...stamp() });
  requestSync();
}

/** Abhaken (trainiert/meditiert) ist erst ab dem Tag selbst möglich. */
export function canCheckOff(day: string): boolean {
  return day <= today();
}

// ---------------------------------------------------------------------------
// Meditation (eins pro Tag)
// ---------------------------------------------------------------------------

export async function meditationForDay(day: string): Promise<Meditation | null> {
  const rows = (await db.meditations.where({ user_id: uid(), day }).toArray()).filter((m) => !m.deleted_at);
  rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return rows[0] ?? null;
}

export async function meditationsBetween(from: string, to: string): Promise<Map<string, Meditation>> {
  const rows = await db.meditations
    .where("[user_id+day]")
    .between([uid(), from], [uid(), to], true, true)
    .toArray();
  const byDay = new Map<string, Meditation>();
  for (const m of rows) {
    if (m.deleted_at) continue;
    const prev = byDay.get(m.day);
    if (!prev || m.updated_at > prev.updated_at) byDay.set(m.day, m);
  }
  return byDay;
}

/** Meditation für einen Tag setzen (done nur bis heute). minutes werden zu bisherigen Minuten addiert, wenn add = true. */
export async function setMeditation(day: string, done: boolean, minutes?: number | null, add = false) {
  if (done && !canCheckOff(day)) throw new Error("Abhaken geht erst an dem Tag selbst.");
  const existing = await meditationForDay(day);
  const nextMinutes =
    minutes === undefined ? (existing?.minutes ?? null) : add && minutes ? (existing?.minutes ?? 0) + minutes : minutes;
  const row: Meditation = existing
    ? { ...existing, done, minutes: nextMinutes, ...stamp() }
    : { id: newId(), user_id: uid(), day, done, minutes: nextMinutes, deleted_at: null, ...stamp() };
  await db.meditations.put(row);
  requestSync();
}

// ---------------------------------------------------------------------------
// Aufenthaltsland (eins pro Tag)
// ---------------------------------------------------------------------------

export async function locationsBetween(from: string, to: string): Promise<Map<string, Location>> {
  const rows = await db.locations
    .where("[user_id+day]")
    .between([uid(), from], [uid(), to], true, true)
    .toArray();
  const byDay = new Map<string, Location>();
  for (const l of rows) {
    if (l.deleted_at) continue;
    const prev = byDay.get(l.day);
    if (!prev || l.updated_at > prev.updated_at) byDay.set(l.day, l);
  }
  return byDay;
}

export async function locationForDay(day: string): Promise<Location | null> {
  return (await locationsBetween(day, day)).get(day) ?? null;
}

const MAX_RANGE_DAYS = 400;

/** Land für alle Tage von `from` bis `to` setzen; country = null entfernt den Eintrag. Rückgabe: Anzahl Tage. */
export async function setLocationRange(from: string, to: string, country: string | null): Promise<number> {
  if (to < from) [from, to] = [to, from];
  const existing = await locationsBetween(from, to);
  const user = uid();
  let count = 0;
  await db.transaction("rw", db.locations, async () => {
    for (let d = from; d <= to && count < MAX_RANGE_DAYS; d = addDays(d, 1), count++) {
      const row = existing.get(d);
      if (country === null) {
        if (row) await db.locations.update(row.id, { deleted_at: nowIso(), ...stamp() });
      } else if (row) {
        if (row.country !== country) await db.locations.update(row.id, { country, ...stamp() });
      } else {
        await db.locations.add({ id: newId(), user_id: user, day: d, country, deleted_at: null, ...stamp() });
      }
    }
  });
  requestSync();
  return count;
}

/** Zuletzt benutzte Länder (für die Auswahl ganz oben). */
export async function recentCountries(limit = 6): Promise<string[]> {
  const rows = await db.locations.where("user_id").equals(uid()).toArray();
  rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const seen: string[] = [];
  for (const r of rows) {
    if (r.deleted_at || seen.includes(r.country)) continue;
    seen.push(r.country);
    if (seen.length >= limit) break;
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Einstellungen (synchronisiert, eine Zeile pro Schlüssel)
// ---------------------------------------------------------------------------

export async function getSetting<T>(key: string): Promise<T | null> {
  const rows = (await db.user_settings.where("key").equals(key).toArray()).filter((r) => r.user_id === uid() && !r.deleted_at);
  rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return (rows[0]?.value as T) ?? null;
}

export async function setSetting(key: string, value: unknown) {
  const user = uid();
  const id = await stableId(`${user}:setting:${key}`);
  await db.user_settings.put({ id, user_id: user, key, value, deleted_at: null, ...stamp() });
  requestSync();
}

// ---------------------------------------------------------------------------
// Trainings-Wochenplan (wiederkehrende Trainings)
// ---------------------------------------------------------------------------

export interface PlanEntry {
  kind: string;
  exercises: Exercise[];
  emoji?: string | null;
}
/** Schlüssel "1" (Montag) … "7" (Sonntag). */
export type TrainingPlan = Partial<Record<string, PlanEntry>>;

const PLAN_KEY = "training_plan";
const PLAN_WEEKS = 12;

export async function getTrainingPlan(): Promise<TrainingPlan> {
  return (await getSetting<TrainingPlan>(PLAN_KEY)) ?? {};
}

/**
 * Wochentag im Plan setzen (entry = null entfernt ihn).
 * Künftige, noch nicht erledigte Plan-Trainings dieses Wochentags werden angepasst.
 */
export async function setPlanDay(weekday: number, entry: PlanEntry | null, keepDay?: string) {
  const plan = { ...(await getTrainingPlan()) };
  if (entry) plan[String(weekday)] = { kind: entry.kind, emoji: entry.emoji ?? null, exercises: withoutValues(entry.exercises) };
  else delete plan[String(weekday)];
  await setSetting(PLAN_KEY, plan);

  const from = addDays(today(), 1);
  const rows = await db.workouts
    .where("[user_id+day]")
    .between([uid(), from], [uid(), addDays(today(), PLAN_WEEKS * 7)], true, true)
    .toArray();
  await db.transaction("rw", db.workouts, async () => {
    for (const w of rows) {
      if (w.deleted_at || !w.from_plan || w.done || w.day === keepDay || isoWeekday(w.day) !== weekday) continue;
      const next = plan[String(weekday)];
      if (next) await db.workouts.update(w.id, { kind: next.kind, emoji: next.emoji ?? null, exercises: next.exercises, ...stamp() });
      else await db.workouts.update(w.id, { deleted_at: nowIso(), ...stamp() });
    }
  });
  await applyTrainingPlan();
}

/**
 * Trägt die Plan-Trainings für heute und die nächsten Wochen ein.
 * Tage mit eigenem Training oder mit entferntem Plan-Training bleiben unberührt.
 */
export async function applyTrainingPlan() {
  const plan = await getTrainingPlan();
  if (Object.keys(plan).length === 0) return;
  const user = uid();
  const from = today();
  const to = addDays(from, PLAN_WEEKS * 7 - 1);
  const rows = await db.workouts.where("[user_id+day]").between([user, from], [user, to], true, true).toArray();
  const taken = new Set(rows.filter((w) => !w.deleted_at).map((w) => w.day));
  const byId = new Map(rows.map((w) => [w.id, w]));
  const add: Workout[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const entry = plan[String(isoWeekday(d))];
    if (!entry || taken.has(d)) continue;
    const id = await stableId(`${user}:plan:${d}`);
    const old = byId.get(id);
    // vom Nutzer entfernt (from_plan = false) → nicht wieder anlegen; vom Plan entfernt → wieder anlegen
    if (old && !old.from_plan) continue;
    add.push({
      id,
      user_id: user,
      day: d,
      kind: entry.kind,
      emoji: entry.emoji ?? null,
      done: false,
      exercises: entry.exercises,
      note: null,
      from_plan: true,
      deleted_at: null,
      ...stamp(),
    });
  }
  if (add.length === 0) return;
  await db.workouts.bulkPut(add);
  requestSync();
}

// ---------------------------------------------------------------------------
// Tagesabschluss
// ---------------------------------------------------------------------------

/** Offene Aufgaben früherer Tage (letzte 60 Tage), älteste zuerst. */
export async function overdueTasks(): Promise<Task[]> {
  const t = today();
  const rows = await tasksInRange(addDays(t, -60), addDays(t, -1));
  return rows.filter((x) => x.status === "open").sort((a, b) => (a.day ?? "").localeCompare(b.day ?? "") || (a.slot ?? 0) - (b.slot ?? 0));
}

/** Aufgabe auf den ersten Werktag ab `from` mit freiem Platz legen (max. 60 Tage). */
export function moveToNextFreeDay(id: string, from: string): Promise<string | null> {
  return scheduleOnFirstFreeDay(id, from, addDays(from, 60), isWeekend, (d) => addDays(d, 1));
}

// ---------------------------------------------------------------------------
// Eigenes Trainings-Emoji (gemerkt pro Trainingsart)
// ---------------------------------------------------------------------------

const EMOJI_KEY = "training_emojis";

export async function getTrainingEmojis(): Promise<Record<string, string>> {
  return (await getSetting<Record<string, string>>(EMOJI_KEY)) ?? {};
}

/**
 * Emoji für eine Trainingsart festlegen (null = Standard).
 * Gilt für dieses Training, alle künftigen dieser Art und den Wochenplan.
 */
export async function setTrainingEmoji(workout: Workout, emoji: string | null) {
  const map = { ...(await getTrainingEmojis()) };
  if (emoji) map[workout.kind] = emoji;
  else delete map[workout.kind];
  await setSetting(EMOJI_KEY, map);

  const rows = await db.workouts.where("[user_id+day]").between([uid(), today()], [uid(), "9999-12-31"], true, true).toArray();
  await db.transaction("rw", db.workouts, async () => {
    await db.workouts.update(workout.id, { emoji, ...stamp() });
    for (const w of rows) {
      if (w.id !== workout.id && !w.deleted_at && w.kind === workout.kind) await db.workouts.update(w.id, { emoji, ...stamp() });
    }
  });
  const plan = await getTrainingPlan();
  let changed = false;
  for (const entry of Object.values(plan)) {
    if (entry && entry.kind === workout.kind) {
      entry.emoji = emoji;
      changed = true;
    }
  }
  if (changed) await setSetting(PLAN_KEY, plan);
  requestSync();
}

// ---------------------------------------------------------------------------
// Eigene Trainings (gespeichert und wiederverwendbar)
// ---------------------------------------------------------------------------

export async function getCustomTrainings(): Promise<CustomTraining[]> {
  return (await getSetting<CustomTraining[]>(CUSTOM_TRAININGS_KEY)) ?? [];
}

/**
 * Eigenes Training anlegen (oldName = null) oder ändern. Gibt bei ungültigem Namen eine Meldung zurück.
 * Beim Umbenennen ziehen alle Tage und der Wochenplan mit. Neue Übungen gelten auch für offene Tage
 * ab heute und den Wochenplan, sofern sie dort noch der alten Vorlage entsprechen.
 */
export async function saveCustomTraining(
  oldName: string | null,
  next: { name: string; emoji: string | null; exercises: Exercise[] },
): Promise<string | null> {
  const name = next.name.trim();
  if (!name) return "Gib dem Training einen Namen.";
  if (findTrainingKind(name)) return `„${name}“ gibt es schon als Standard-Training.`;
  const list = await getCustomTrainings();
  const clash = findCustomTraining(list, name);
  if (clash && clash.name !== oldName) return `„${clash.name}“ gibt es schon.`;

  const from = oldName ?? name;
  const old = list.find((t) => t.name === from);
  const exercises = withoutValues(next.exercises);
  const entry: CustomTraining = { name, exercises };
  await setSetting(CUSTOM_TRAININGS_KEY, old ? list.map((t) => (t === old ? entry : t)) : [...list, entry]);

  const emojis = { ...(await getTrainingEmojis()) };
  delete emojis[from];
  if (next.emoji) emojis[name] = next.emoji;
  await setSetting(EMOJI_KEY, emojis);

  const plan = await getTrainingPlan();
  const planned = Object.values(plan).filter((e) => e?.kind === from);
  for (const e of planned) {
    if (!e) continue;
    e.kind = name;
    e.emoji = next.emoji;
    if (old && sameExercises(e.exercises, old.exercises)) e.exercises = exercises;
  }
  if (planned.length) await setSetting(PLAN_KEY, plan);

  const t = today();
  const rows = (await db.workouts.where("user_id").equals(uid()).toArray()).filter((w) => !w.deleted_at && w.kind === from);
  await db.transaction("rw", db.workouts, async () => {
    for (const w of rows) {
      const patch: Partial<Workout> = {};
      if (w.kind !== name) patch.kind = name;
      if (w.day >= t) {
        if ((w.emoji ?? null) !== next.emoji) patch.emoji = next.emoji;
        const current = w.exercises ?? [];
        const untouched = !w.done && current.every((e) => e.value === null && e.weight == null);
        if (old && untouched && sameExercises(current, old.exercises) && !sameExercises(current, exercises)) patch.exercises = exercises;
      }
      if (Object.keys(patch).length) await db.workouts.update(w.id, { ...patch, ...stamp() });
    }
  });
  requestSync();
  return null;
}

/** Aus der Auswahl löschen. Bereits eingetragene Tage und der Wochenplan bleiben. */
export async function deleteCustomTraining(name: string) {
  await setSetting(CUSTOM_TRAININGS_KEY, (await getCustomTrainings()).filter((t) => t.name !== name));
}

// ---------------------------------------------------------------------------
// Projekte, Meilensteine und Termine
// ---------------------------------------------------------------------------

export async function allProjects(includeArchived = false): Promise<Project[]> {
  const rows = await db.projects.where("user_id").equals(uid()).toArray();
  return rows
    .filter((p) => !p.deleted_at && (includeArchived || !p.archived_at))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

export async function getProject(id: string): Promise<Project | null> {
  const p = await db.projects.get(id);
  return p && !p.deleted_at ? p : null;
}

export async function addProject(name: string, emoji: string): Promise<string> {
  const id = newId();
  await db.projects.add({
    id,
    user_id: uid(),
    name: name.trim().slice(0, 80) || "Neues Projekt",
    emoji: emoji || "📁",
    note: null,
    archived_at: null,
    deleted_at: null,
    ...stamp(),
  });
  requestSync();
  return id;
}

export async function updateProject(id: string, patch: Partial<Pick<Project, "name" | "emoji" | "note" | "archived_at">>) {
  await db.projects.update(id, { ...patch, ...stamp() });
  requestSync();
}

/** Eigene Reihenfolge im Projekt (Projekt-ID → IDs), unabhängig von der Reihenfolge am Tag. */
const ORDER_KEYS = { tasks: "project_task_order", notes: "project_note_order" } as const;
type OrderMap = Record<string, string[]>;

async function projectRank(kind: keyof typeof ORDER_KEYS, projectId: string): Promise<Map<string, number>> {
  const ids = (await getSetting<OrderMap>(ORDER_KEYS[kind]))?.[projectId] ?? [];
  return new Map(ids.map((id, i) => [id, i]));
}

/**
 * Aufgabe oder Notiz im Projekt verschieben. `shown` sind die Einträge der angezeigten Liste
 * (Filter, Meilenstein); alle anderen behalten ihren Platz.
 */
export async function moveInProject(kind: keyof typeof ORDER_KEYS, projectId: string, shown: string[], from: number, to: number) {
  const next = [...shown];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  const visible = new Set(shown);
  const rows: { id: string }[] = kind === "tasks" ? await tasksForProject(projectId) : await notesForProject(projectId);
  const all = rows.map((r) => (visible.has(r.id) ? next.shift()! : r.id));
  await setSetting(ORDER_KEYS[kind], { ...(await getSetting<OrderMap>(ORDER_KEYS[kind])), [projectId]: all });
}

/** Offene zuerst, dann eigene Reihenfolge; noch nicht einsortierte (neue) Aufgaben stehen unten. */
export async function tasksForProject(projectId: string): Promise<Task[]> {
  const rows = await db.tasks.where("project_id").equals(projectId).toArray();
  const rank = await projectRank("tasks", projectId);
  const at = (t: Task) => rank.get(t.id) ?? rank.size;
  return rows
    .filter((t) => t.user_id === uid() && !t.deleted_at)
    .sort(
      (a, b) =>
        Number(a.status === "done") - Number(b.status === "done") ||
        at(a) - at(b) ||
        (a.day ?? "9999").localeCompare(b.day ?? "9999") ||
        a.position - b.position,
    );
}

/** Eigene Reihenfolge; noch nicht einsortierte (neue) Notizen stehen oben, neueste zuerst. */
export async function notesForProject(projectId: string): Promise<Note[]> {
  const rows = await db.notes.where("project_id").equals(projectId).toArray();
  const rank = await projectRank("notes", projectId);
  const at = (n: Note) => rank.get(n.id) ?? -1;
  return rows
    .filter((n) => n.user_id === uid() && !n.deleted_at && !n.archived_at)
    .sort((a, b) => at(a) - at(b) || b.day.localeCompare(a.day) || b.position - a.position);
}

/** Projekt und Meilenstein gehören zusammen: ein anderes Projekt löst den alten Meilenstein. */
export async function setTaskProject(id: string, projectId: string | null, milestoneId: string | null = null) {
  await db.tasks.update(id, { project_id: projectId, milestone_id: milestoneId, ...stamp() });
  requestSync();
}

export async function setTaskTopic(id: string, topicId: string | null) {
  await db.tasks.update(id, { topic_id: topicId, ...stamp() });
  requestSync();
}

export async function setTaskDeadline(id: string, deadline: string | null) {
  await db.tasks.update(id, { deadline, ...stamp() });
  requestSync();
}

export async function setNoteProject(id: string, projectId: string | null, milestoneId: string | null = null) {
  await updateNote(id, { project_id: projectId, milestone_id: milestoneId });
}

export async function itemsForProject(projectId: string): Promise<ProjectItem[]> {
  const rows = await db.project_items.where("project_id").equals(projectId).toArray();
  return rows
    .filter((i) => i.user_id === uid() && !i.deleted_at)
    .sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? ""));
}

export async function milestonesForProject(projectId: string): Promise<ProjectItem[]> {
  return (await itemsForProject(projectId)).filter((i) => i.kind === "milestone");
}

/** Meilensteine und Termine aller aktiven Projekte im Zeitraum, mit dem Projekt dazu. */
export async function projectItemsBetween(from: string, to: string): Promise<(ProjectItem & { project: Project })[]> {
  const rows = await db.project_items.where("[user_id+day]").between([uid(), from], [uid(), to], true, true).toArray();
  const projects = new Map((await allProjects()).map((p) => [p.id, p]));
  return rows
    .filter((i) => !i.deleted_at && projects.has(i.project_id))
    .map((i) => ({ ...i, project: projects.get(i.project_id)! }))
    .sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? ""));
}

export async function addProjectItem(projectId: string, kind: ProjectItemKind, title: string, day: string, time: string | null) {
  await db.project_items.add({
    id: newId(),
    user_id: uid(),
    project_id: projectId,
    kind,
    title: title.trim().slice(0, 200),
    day,
    time: kind === "event" && time ? time : null,
    done: false,
    deleted_at: null,
    ...stamp(),
  });
  requestSync();
}

export async function updateProjectItem(id: string, patch: Partial<Pick<ProjectItem, "title" | "day" | "time" | "done">>) {
  await db.project_items.update(id, { ...patch, ...stamp() });
  requestSync();
}

export async function removeProjectItem(id: string) {
  await db.project_items.update(id, { deleted_at: nowIso(), ...stamp() });
  requestSync();
}
