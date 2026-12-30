import "server-only";
import { addDays, isoWeek, isWeekend, weekDays } from "@/lib/dates";
import { getAdmin } from "@/lib/server/admin";
import { linkLabel, mergeLinks, splitLinks, type Link } from "@/lib/links";
import { CUSTOM_TRAININGS_KEY, defaultExercises, findCustomTraining, findTrainingKind, trainingKind, withoutValues, type CustomTraining } from "@/lib/training";
import { countryName, findCountry, flag } from "@/lib/countries";
import { eventsByDay, loadEvents, type CalendarSource } from "@/lib/server/calendar";
import { createHash } from "node:crypto";

/**
 * Datenzugriff für die KI-Werkzeuge. Jede Funktion arbeitet für genau einen Nutzer
 * und protokolliert Änderungen im change_log (für "rückgängig").
 * Zeilen bekommen updated_at = jetzt; synced_at setzt der Datenbank-Trigger,
 * dadurch holen sich die Geräte die Änderungen beim nächsten Sync bzw. per Realtime.
 */

export const MAX_PER_DAY = 3;
const UNIQUE_VIOLATION = "23505";

export type Size = "S" | "M" | "L";

export interface TaskRow {
  id: string;
  user_id: string;
  title: string;
  status: "open" | "done";
  size: Size | null;
  size_source: "user" | "ai" | null;
  day: string | null;
  slot: number | null;
  origin_day: string | null;
  position: number;
  updated_at: string;
  deleted_at: string | null;
  project_id?: string | null;
  milestone_id?: string | null;
  topic_id?: string | null;
  deadline?: string | null;
  links?: Link[] | null;
}

interface NoteRow {
  id: string;
  user_id: string;
  day: string;
  topic_id: string | null;
  content: string;
  position: number;
  updated_at: string;
  deleted_at: string | null;
  project_id?: string | null;
  milestone_id?: string | null;
  links?: Link[] | null;
}

const linkView = (links?: Link[] | null) => (links?.length ? links.map((l) => ({ name: linkLabel(l), url: l.url })) : undefined);

/** "Heute" in der Zeitzone des Nutzers (Server läuft in UTC). */
export function todayIn(timeZone = process.env.APP_TIMEZONE || "Europe/Zurich"): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const now = () => new Date().toISOString();

export class Ctx {
  readonly batchId = crypto.randomUUID();
  private changes = 0;
  constructor(readonly userId: string) {}

  get db() {
    return getAdmin();
  }

  async log(entity: "tasks" | "notes" | "topics" | "workouts" | "meditations" | "locations" | "user_settings" | "projects" | "project_items", entityId: string, before: unknown, after: unknown, summary: string) {
    this.changes++;
    const { error } = await this.db.from("change_log").insert({
      user_id: this.userId,
      batch_id: this.batchId,
      actor: "ai",
      entity,
      entity_id: entityId,
      before,
      after,
      summary,
    });
    if (error) throw error;
  }

  get changed() {
    return this.changes;
  }
}

// ---------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------

export async function tasksBetween(ctx: Ctx, from: string, to: string): Promise<TaskRow[]> {
  const { data, error } = await ctx.db
    .from("tasks")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .gte("day", from)
    .lte("day", to)
    .order("day")
    .order("slot");
  if (error) throw error;
  return data as TaskRow[];
}

export async function backlog(ctx: Ctx): Promise<TaskRow[]> {
  const { data, error } = await ctx.db
    .from("tasks")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .is("day", null)
    .eq("status", "open")
    .order("position");
  if (error) throw error;
  return data as TaskRow[];
}

export async function getTask(ctx: Ctx, id: string): Promise<TaskRow> {
  const { data, error } = await ctx.db
    .from("tasks")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(`Aufgabe ${id} nicht gefunden`);
  return data as TaskRow;
}

async function topicNames(ctx: Ctx): Promise<Map<string, string>> {
  const { data, error } = await ctx.db.from("topics").select("id, name").eq("user_id", ctx.userId).is("deleted_at", null);
  if (error) throw error;
  return new Map((data ?? []).map((t) => [t.id as string, t.name as string]));
}

/** Kompakte Darstellung einer Aufgabe für die KI. */
function view(t: TaskRow, topics: Map<string, string>) {
  return {
    id: t.id,
    titel: t.title,
    status: t.status === "done" ? "erledigt" : "offen",
    groesse: t.size,
    groesse_von: t.size_source === "ai" ? "ki" : t.size_source === "user" ? "nutzer" : null,
    tag: t.day,
    platz: t.slot,
    urspruenglich_geplant: t.origin_day && t.origin_day !== t.day ? t.origin_day : undefined,
    projekt_id: t.project_id ?? undefined,
    meilenstein_id: t.milestone_id ?? undefined,
    thema: topics.get(t.topic_id ?? "") ?? undefined,
    deadline: t.deadline ?? undefined,
    links: linkView(t.links),
  };
}

export async function taskViews(ctx: Ctx, tasks: TaskRow[]) {
  const topics = tasks.some((t) => t.topic_id) ? await topicNames(ctx) : new Map<string, string>();
  return tasks.map((t) => view(t, topics));
}

const taskView = async (ctx: Ctx, task: TaskRow) => (await taskViews(ctx, [task]))[0];

export async function week(ctx: Ctx, day: string) {
  const days = weekDays(day);
  const tasks = await tasksBetween(ctx, days[0], days[6]);
  const views = await taskViews(ctx, tasks);
  const trainings = await workoutsBetween(ctx, days[0], days[6]).catch(() => [] as WorkoutRow[]);
  const meditated = await meditationsBetween(ctx, days[0], days[6]).catch(() => [] as MeditationRow[]);
  const places = await locationsBetween(ctx, days[0], days[6]).catch(() => [] as LocationRow[]);
  const termine = await calendarByDay(ctx, days);
  const projektTermine = await projectItemsBetween(ctx, days[0], days[6]).catch(() => [] as ProjectItemView[]);
  return {
    kw: isoWeek(day),
    von: days[0],
    bis: days[6],
    tage: days.map((d) => {
      const list = views.filter((t) => t.tag === d);
      return {
        datum: d,
        wochenende: isWeekend(d),
        freie_plaetze: MAX_PER_DAY - list.length,
        aufgaben: list,
        training: (() => {
          const w = trainings.find((t) => t.day === d);
          return w ? workoutView(w) : null;
        })(),
        land: (() => {
          const l = places.find((x) => x.day === d);
          return l ? `${flag(l.country)} ${countryName(l.country)}` : null;
        })(),
        termine: termine?.get(d) ?? undefined,
        projekt_termine: (() => {
          const list = projektTermine.filter((i) => i.tag === d);
          return list.length ? list : undefined;
        })(),
        meditiert: (() => {
          const m = meditated.find((x) => x.day === d);
          return m?.done ? (m.minutes ? `ja, ${m.minutes} Min.` : "ja") : false;
        })(),
      };
    }),
  };
}

export async function overview(ctx: Ctx, day: string) {
  const w = await week(ctx, day);
  const prevFrom = addDays(w.von, -7);
  const prevTo = addDays(w.von, -1);
  const previous = (await tasksBetween(ctx, prevFrom, prevTo)).filter((t) => t.status === "open");
  const bl = await backlog(ctx);
  return {
    heute: day,
    woche: w,
    offen_aus_vorwoche: await taskViews(ctx, previous),
    backlog: await taskViews(ctx, bl),
    regeln:
      "Max. 3 Aufgaben pro Tag. Größen: S = unter 1 Std., M = halber Tag, L = fast ganzer Tag. " +
      "Wochenenden nur auf ausdrücklichen Wunsch verplanen.",
  };
}

export async function freeSlots(ctx: Ctx, from: string, to: string, includeWeekends: boolean) {
  const tasks = await tasksBetween(ctx, from, to);
  const out: { datum: string; frei: number; wochenende: boolean; vorhandene_groessen: (Size | null)[] }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const weekend = isWeekend(d);
    if (weekend && !includeWeekends) continue;
    const list = tasks.filter((t) => t.day === d);
    out.push({ datum: d, frei: MAX_PER_DAY - list.length, wochenende: weekend, vorhandene_groessen: list.map((t) => t.size) });
    if (out.length > 62) break;
  }
  return out;
}

export async function searchNotes(
  ctx: Ctx,
  opts: { query?: string; topic?: string; from?: string; to?: string; limit: number; archived?: boolean },
) {
  const names = await topicNames(ctx);
  let q = ctx.db
    .from("notes")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .order("day", { ascending: false })
    .limit(1000);
  if (opts.from) q = q.gte("day", opts.from);
  if (opts.to) q = q.lte("day", opts.to);
  const { data: rows, error } = await q;
  if (error) throw error;
  // archivierte Notizen nur auf Wunsch
  const data = (rows as (NoteRow & { archived_at?: string | null })[]).filter((n) => Boolean(opts.archived) === Boolean(n.archived_at));

  const needle = opts.query?.trim().toLowerCase();
  const topic = opts.topic?.trim().toLowerCase();
  return (data ?? [])
    .map((n) => ({ id: n.id as string, tag: n.day as string, thema: names.get(n.topic_id as string) ?? null, projekt_id: n.project_id ?? undefined, meilenstein_id: n.milestone_id ?? undefined, text: n.content as string, links: linkView(n.links) }))
    .filter((n) => n.text.trim() !== "" || n.links)
    .filter((n) => !topic || (n.thema ?? "").toLowerCase() === topic)
    .filter((n) => !needle || n.text.toLowerCase().includes(needle) || JSON.stringify(n.links ?? []).toLowerCase().includes(needle) || (n.thema ?? "").toLowerCase().includes(needle))
    .slice(0, opts.limit);
}

// ---------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------

async function freeSlotOn(ctx: Ctx, day: string, exceptId?: string): Promise<number | null> {
  const used = new Set((await tasksBetween(ctx, day, day)).filter((t) => t.id !== exceptId).map((t) => t.slot));
  for (let s = 1; s <= MAX_PER_DAY; s++) if (!used.has(s)) return s;
  return null;
}

/** Aufgabe auf einen Tag (erster freier Platz) oder ins Backlog legen. Wirft, wenn der Tag voll ist. */
async function placeTask(ctx: Ctx, task: TaskRow, day: string | null): Promise<TaskRow> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let patch: Partial<TaskRow>;
    if (day === null) {
      patch = { day: null, slot: null, position: Date.now() };
    } else {
      const slot = await freeSlotOn(ctx, day, task.id);
      if (slot === null) throw new Error(`Der ${day} hat schon ${MAX_PER_DAY} Aufgaben.`);
      patch = { day, slot, origin_day: task.origin_day ?? day };
    }
    const { data, error } = await ctx.db
      .from("tasks")
      .update({ ...patch, updated_at: now() })
      .eq("user_id", ctx.userId)
      .eq("id", task.id)
      .select("*")
      .single();
    if (!error) return data as TaskRow;
    if (error.code !== UNIQUE_VIOLATION) throw error; // Platz gerade belegt worden: neu versuchen
  }
  throw new Error(`Der ${day} hat schon ${MAX_PER_DAY} Aufgaben.`);
}

export async function createTask(
  ctx: Ctx,
  title: string,
  day: string | null,
  size: Size | null,
  projectId: string | null = null,
  deadline: string | null = null,
  extraLinks: Link[] = [],
  milestoneId: string | null = null,
  topic: string | null = null,
) {
  const split = splitLinks(title);
  const links = mergeLinks(extraLinks, split.links);
  if (milestoneId) projectId = (await getMilestone(ctx, milestoneId, projectId)).project_id;
  else if (projectId) await getProjectRow(ctx, projectId);
  const topicId = topic?.trim() ? await ensureTopic(ctx, topic) : null;
  const id = crypto.randomUUID();
  const base = {
    id,
    user_id: ctx.userId,
    title: split.text,
    status: "open",
    size,
    size_source: size ? "ai" : null,
    day: null,
    slot: null,
    origin_day: null,
    position: Date.now(),
    updated_at: now(),
    deleted_at: null,
    ...(projectId ? { project_id: projectId } : {}),
    ...(milestoneId ? { milestone_id: milestoneId } : {}),
    ...(topicId ? { topic_id: topicId } : {}),
    ...(deadline ? { deadline } : {}),
    ...(links.length ? { links } : {}),
  };
  const { data, error } = await ctx.db.from("tasks").insert(base).select("*").single();
  if (error) throw error;
  let task = data as TaskRow;
  let note: string | undefined;
  if (day) {
    try {
      task = await placeTask(ctx, task, day);
    } catch (e) {
      note = `${(e as Error).message} Die Aufgabe liegt im Backlog.`;
    }
  }
  await ctx.log("tasks", id, null, task, `Aufgabe angelegt: ${task.title}`);
  return { aufgabe: await taskView(ctx, task), hinweis: note };
}

export async function updateTask(
  ctx: Ctx,
  id: string,
  changes: { title?: string; size?: Size | null; status?: "open" | "done"; deadline?: string | null; links?: Link[]; topic?: string | null },
) {
  const before = await getTask(ctx, id);
  const patch: Partial<TaskRow> = { updated_at: now() };
  if (changes.deadline !== undefined) patch.deadline = changes.deadline;
  if (changes.links !== undefined) patch.links = changes.links;
  if (changes.topic !== undefined) patch.topic_id = changes.topic?.trim() ? await ensureTopic(ctx, changes.topic) : null;
  if (changes.title !== undefined) {
    const split = splitLinks(changes.title);
    patch.title = split.text;
    if (split.links.length) patch.links = mergeLinks(patch.links ?? before.links, split.links);
  }
  if (changes.status !== undefined) patch.status = changes.status;
  if (changes.size !== undefined) {
    patch.size = changes.size;
    patch.size_source = changes.size ? "ai" : null;
  }
  const { data, error } = await ctx.db.from("tasks").update(patch).eq("user_id", ctx.userId).eq("id", id).select("*").single();
  if (error) throw error;
  await ctx.log("tasks", id, before, data, `Aufgabe geändert: ${before.title}`);
  return taskView(ctx, data as TaskRow);
}

export async function moveTask(ctx: Ctx, id: string, day: string | null) {
  const before = await getTask(ctx, id);
  if (before.day === day) return taskView(ctx, before);
  const after = await placeTask(ctx, before, day);
  await ctx.log("tasks", id, before, after, `Aufgabe verschoben: ${before.title} → ${day ?? "Backlog"}`);
  return taskView(ctx, after);
}

export async function deleteTask(ctx: Ctx, id: string) {
  const before = await getTask(ctx, id);
  const { data, error } = await ctx.db
    .from("tasks")
    .update({ deleted_at: now(), updated_at: now() })
    .eq("user_id", ctx.userId)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  await ctx.log("tasks", id, before, data, `Aufgabe gelöscht: ${before.title}`);
  return { geloescht: before.title };
}

async function ensureTopic(ctx: Ctx, name: string): Promise<string> {
  const clean = name.trim();
  const existing = [...(await topicNames(ctx)).entries()].find(([, n]) => n.toLowerCase() === clean.toLowerCase());
  if (existing) return existing[0];
  const row = { id: crypto.randomUUID(), user_id: ctx.userId, name: clean, color: null, updated_at: now(), deleted_at: null };
  const { error } = await ctx.db.from("topics").insert(row);
  if (error) throw error;
  await ctx.log("topics", row.id, null, row, `Thema angelegt: ${clean}`);
  return row.id;
}

export async function addNote(ctx: Ctx, day: string, content: string, topic?: string, projectId?: string | null, links: Link[] = [], milestoneId: string | null = null) {
  const topicId = topic?.trim() ? await ensureTopic(ctx, topic) : null;
  if (milestoneId) projectId = (await getMilestone(ctx, milestoneId, projectId)).project_id;
  else if (projectId) await getProjectRow(ctx, projectId);
  const row: NoteRow = {
    id: crypto.randomUUID(),
    user_id: ctx.userId,
    day,
    topic_id: topicId,
    content,
    position: Date.now(),
    updated_at: now(),
    deleted_at: null,
    ...(projectId ? { project_id: projectId } : {}),
    ...(milestoneId ? { milestone_id: milestoneId } : {}),
    ...(links.length ? { links } : {}),
  };
  const { error } = await ctx.db.from("notes").insert(row);
  if (error) throw error;
  await ctx.log("notes", row.id, null, row, `Notiz angelegt am ${day}`);
  return { id: row.id, tag: day, thema: topic?.trim() || null };
}

/** Notiz bearbeiten: Text ersetzen oder ergänzen, Thema/Projekt ändern, auf anderen Tag verschieben, (de)archivieren. */
export async function updateNote(
  ctx: Ctx,
  id: string,
  changes: { content?: string; append?: string; topic?: string | null; day?: string; project_id?: string | null; milestone_id?: string | null; archived?: boolean; links?: Link[] },
) {
  const { data: before, error: e0 } = await ctx.db
    .from("notes")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (e0) throw e0;
  if (!before) throw new Error(`Notiz ${id} nicht gefunden.`);
  const note = before as NoteRow & { archived_at?: string | null; project_id?: string | null };

  const patch: Record<string, unknown> = { updated_at: now() };
  const what: string[] = [];
  if (changes.content !== undefined) {
    patch.content = changes.content;
    what.push("Text ersetzt");
  }
  if (changes.append) {
    const base = (patch.content as string | undefined) ?? note.content;
    patch.content = base.trim() ? `${base.replace(/\s+$/, "")}\n\n${changes.append}` : changes.append;
    what.push("Text ergänzt");
  }
  if (changes.topic !== undefined) {
    patch.topic_id = changes.topic?.trim() ? await ensureTopic(ctx, changes.topic) : null;
    what.push(changes.topic?.trim() ? `Thema „${changes.topic.trim()}“` : "Thema entfernt");
  }
  if (changes.day && changes.day !== note.day) {
    patch.day = changes.day;
    patch.position = Date.now();
    what.push(`verschoben ${note.day} → ${changes.day}`);
  }
  if (changes.project_id !== undefined || changes.milestone_id !== undefined) {
    const assigned = await resolveAssignment(ctx, changes.project_id, changes.milestone_id);
    Object.assign(patch, assigned.patch);
    what.push(assigned.text);
  }
  if (changes.archived !== undefined) {
    patch.archived_at = changes.archived ? now() : null;
    what.push(changes.archived ? "archiviert" : "wiederhergestellt");
  }
  if (changes.links !== undefined) {
    patch.links = changes.links;
    what.push("Links geändert");
  }
  if (what.length === 0) throw new Error("Nichts zu ändern angegeben.");

  const { data, error } = await ctx.db.from("notes").update(patch).eq("user_id", ctx.userId).eq("id", id).select("*").single();
  const err = projectsError(error);
  if (err) throw err;
  if (error) throw error;
  await ctx.log("notes", id, before, data, `Notiz geändert: ${what.join(", ")}`);
  const row = data as NoteRow & { archived_at?: string | null; project_id?: string | null };
  const names = await topicNames(ctx);
  return {
    id,
    tag: row.day,
    thema: row.topic_id ? (names.get(row.topic_id) ?? null) : null,
    projekt_id: row.project_id ?? null,
    meilenstein_id: row.milestone_id ?? null,
    archiviert: Boolean(row.archived_at),
    text: row.content,
    links: linkView(row.links),
    geaendert: what,
  };
}

// ---------------------------------------------------------------------------
// Training (eins pro Tag)
// ---------------------------------------------------------------------------

interface WorkoutRow {
  id: string;
  user_id: string;
  day: string;
  kind: string;
  done: boolean;
  exercises: { name: string; unit: "reps" | "min"; value: number | null; weight?: number | null }[];
  note: string | null;
  emoji?: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export function workoutView(w: WorkoutRow) {
  const kind = trainingKind(w.kind);
  return {
    tag: w.day,
    training: `${w.emoji || kind.emoji} ${kind.label}`,
    erledigt: w.done,
    uebungen: w.exercises.map((e) => ({
      name: e.name,
      einheit: e.unit === "reps" ? "Wiederholungen" : "Minuten",
      geschafft: e.value,
      gewicht_kg: e.weight ?? undefined,
    })),
    notiz: w.note ?? undefined,
  };
}

/** Je Tag das zuletzt geänderte Training. */
export async function workoutsBetween(ctx: Ctx, from: string, to: string): Promise<WorkoutRow[]> {
  const { data, error } = await ctx.db
    .from("workouts")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .gte("day", from)
    .lte("day", to)
    .order("updated_at", { ascending: false });
  if (error?.code === "PGRST205" || error?.code === "42P01") {
    throw new Error("Training ist noch nicht eingerichtet: supabase/migrations/0003_training.sql in Supabase ausführen.");
  }
  if (error) throw error;
  const byDay = new Map<string, WorkoutRow>();
  for (const w of data as WorkoutRow[]) if (!byDay.has(w.day)) byDay.set(w.day, w);
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export async function listWorkouts(ctx: Ctx, from: string, to: string) {
  const rows = await workoutsBetween(ctx, from, to);
  return {
    trainings: rows.map(workoutView),
    erledigt: rows.filter((w) => w.done && w.kind !== "ruhetag").length,
    geplant: rows.filter((w) => w.kind !== "ruhetag").length,
  };
}

/** Standard-Art, gespeichertes eigenes Training oder freier Name – mit Übungen und Emoji. */
async function resolveTraining(ctx: Ctx, name: string) {
  const [custom, emojis] = await Promise.all([
    getSettingValue<CustomTraining[]>(ctx, CUSTOM_TRAININGS_KEY),
    getSettingValue<Record<string, string>>(ctx, "training_emojis"),
  ]);
  const builtIn = findTrainingKind(name);
  const saved = builtIn ? undefined : findCustomTraining(custom ?? [], name);
  const key = builtIn?.key ?? saved?.name ?? name.trim();
  return { key, emoji: emojis?.[key] ?? null, exercises: saved ? withoutValues(saved.exercises) : defaultExercises(key) };
}

/**
 * Training eines Tages setzen oder ändern. kind = Art (z. B. „Rücken“) oder eigener Name;
 * eine neue Art setzt die Übungen auf die Vorschläge zurück.
 */
export async function setWorkout(
  ctx: Ctx,
  day: string,
  changes: { kind?: string; done?: boolean; note?: string | null; exercises?: WorkoutRow["exercises"] },
) {
  const [before] = await workoutsBetween(ctx, day, day);
  const picked = changes.kind ? await resolveTraining(ctx, changes.kind) : undefined;
  const kindKey = picked?.key;
  if (!before && !kindKey) throw new Error(`Am ${day} ist noch kein Training eingetragen – gib eine Art an.`);

  const stamp = now();
  const row: WorkoutRow = before
    ? { ...before, updated_at: stamp }
    : {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        day,
        kind: kindKey!,
        done: false,
        exercises: picked!.exercises,
        note: null,
        emoji: picked!.emoji,
        updated_at: stamp,
        deleted_at: null,
      };
  if (before && picked && picked.key !== before.kind) {
    row.kind = picked.key;
    row.emoji = picked.emoji;
    row.exercises = picked.exercises;
    row.done = false;
  }
  if (changes.exercises) {
    // Gewicht nicht angegeben = behalten, null = entfernen
    row.exercises = changes.exercises.map((e) =>
      e.weight === undefined ? { ...e, weight: row.exercises.find((x) => x.name === e.name)?.weight ?? null } : e,
    );
  }
  if ("from_plan" in row && (changes.exercises || changes.note !== undefined || (kindKey && kindKey !== before?.kind))) {
    (row as WorkoutRow & { from_plan?: boolean }).from_plan = false;
  }
  if (changes.done && day > todayIn()) throw new Error("Ein Training kann erst an dem Tag selbst als erledigt markiert werden.");
  if (changes.done !== undefined) row.done = changes.done;
  if (changes.note !== undefined) row.note = changes.note?.trim() || null;

  const clean: Record<string, unknown> = { ...row };
  delete clean.synced_at;
  const { data, error } = await ctx.db.from("workouts").upsert(clean).select("*").single();
  if (error) throw error;
  await ctx.log("workouts", row.id, before ?? null, data, `Training ${day}: ${trainingKind(row.kind).label}`);
  return workoutView(data as WorkoutRow);
}

export async function deleteWorkout(ctx: Ctx, day: string) {
  const [before] = await workoutsBetween(ctx, day, day);
  if (!before) return { hinweis: `Am ${day} ist kein Training eingetragen.` };
  const { data, error } = await ctx.db
    .from("workouts")
    .update({ deleted_at: now(), updated_at: now(), ...("from_plan" in before ? { from_plan: false } : {}) })
    .eq("user_id", ctx.userId)
    .eq("id", before.id)
    .select("*")
    .single();
  if (error) throw error;
  await ctx.log("workouts", before.id, before, data, `Training entfernt am ${day}`);
  return { entfernt: trainingKind(before.kind).label, tag: day };
}

// ---------------------------------------------------------------------------
// Meditation (eins pro Tag)
// ---------------------------------------------------------------------------

interface MeditationRow {
  id: string;
  user_id: string;
  day: string;
  done: boolean;
  minutes: number | null;
  updated_at: string;
  deleted_at: string | null;
}

export async function meditationsBetween(ctx: Ctx, from: string, to: string): Promise<MeditationRow[]> {
  const { data, error } = await ctx.db
    .from("meditations")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .gte("day", from)
    .lte("day", to)
    .order("updated_at", { ascending: false });
  if (error?.code === "PGRST205" || error?.code === "42P01") {
    throw new Error("Meditation ist noch nicht eingerichtet: supabase/migrations/0004_meditation.sql in Supabase ausführen.");
  }
  if (error) throw error;
  const byDay = new Map<string, MeditationRow>();
  for (const m of data as MeditationRow[]) if (!byDay.has(m.day)) byDay.set(m.day, m);
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export async function setMeditation(ctx: Ctx, day: string, done: boolean, minutes?: number | null) {
  if (done && day > todayIn()) throw new Error("Meditation kann erst an dem Tag selbst abgehakt werden.");
  const [before] = await meditationsBetween(ctx, day, day);
  const row: MeditationRow = before
    ? { ...before, done, minutes: minutes === undefined ? before.minutes : minutes, updated_at: now() }
    : { id: crypto.randomUUID(), user_id: ctx.userId, day, done, minutes: minutes ?? null, updated_at: now(), deleted_at: null };
  const clean: Record<string, unknown> = { ...row };
  delete clean.synced_at;
  const { data, error } = await ctx.db.from("meditations").upsert(clean).select("*").single();
  if (error) throw error;
  await ctx.log("meditations", row.id, before ?? null, data, `Meditation ${day}: ${done ? "ja" : "nein"}`);
  return { tag: day, meditiert: done, minuten: row.minutes };
}

// ---------------------------------------------------------------------------
// Aufenthaltsland (eins pro Tag)
// ---------------------------------------------------------------------------

interface LocationRow {
  id: string;
  user_id: string;
  day: string;
  country: string;
  updated_at: string;
  deleted_at: string | null;
}

export async function locationsBetween(ctx: Ctx, from: string, to: string): Promise<LocationRow[]> {
  const { data, error } = await ctx.db
    .from("locations")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .gte("day", from)
    .lte("day", to)
    .order("updated_at", { ascending: false })
    .limit(5000);
  if (error?.code === "PGRST205" || error?.code === "42P01") {
    throw new Error("Länder sind noch nicht eingerichtet: supabase/migrations/0005_locations.sql in Supabase ausführen.");
  }
  if (error) throw error;
  const byDay = new Map<string, LocationRow>();
  for (const l of data as LocationRow[]) if (!byDay.has(l.day)) byDay.set(l.day, l);
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export async function listLocations(ctx: Ctx, from: string, to: string) {
  const rows = await locationsBetween(ctx, from, to);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.country, (counts.get(r.country) ?? 0) + 1);
  // Zusammenhängende Abschnitte statt jeden Tag einzeln
  const abschnitte: { von: string; bis: string; land: string }[] = [];
  for (const r of rows) {
    const last = abschnitte[abschnitte.length - 1];
    if (last && last.land === r.country && addDays(last.bis, 1) === r.day) last.bis = r.day;
    else abschnitte.push({ von: r.day, bis: r.day, land: r.country });
  }
  return {
    abschnitte: abschnitte.map((a) => ({ ...a, land: `${flag(a.land)} ${countryName(a.land)}` })),
    tage_pro_land: [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([c, n]) => ({ land: `${flag(c)} ${countryName(c)}`, tage: n })),
  };
}

/** Land für einen Zeitraum setzen (country = null entfernt). */
export async function setLocations(ctx: Ctx, from: string, to: string, country: string | null) {
  if (to < from) throw new Error("bis liegt vor von");
  let code: string | null = null;
  if (country !== null) {
    const found = findCountry(country);
    if (!found) throw new Error(`Land „${country}“ nicht erkannt – ISO-Code (z. B. CH) oder deutschen Namen angeben.`);
    code = found.code;
  }
  const existing = new Map((await locationsBetween(ctx, from, to)).map((r) => [r.day, r]));
  const stamp = now();
  const rows: LocationRow[] = [];
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (++n > 400) throw new Error("Höchstens 400 Tage auf einmal.");
    const before = existing.get(d);
    if (code === null) {
      if (before) rows.push({ ...before, deleted_at: stamp, updated_at: stamp });
    } else if (!before || before.country !== code) {
      rows.push(before ? { ...before, country: code, updated_at: stamp } : { id: crypto.randomUUID(), user_id: ctx.userId, day: d, country: code, updated_at: stamp, deleted_at: null });
    }
  }
  if (rows.length) {
    const clean = rows.map((r) => {
      const c: Record<string, unknown> = { ...r };
      delete c.synced_at;
      return c;
    });
    const { error } = await ctx.db.from("locations").upsert(clean);
    if (error) throw error;
    // Ein Eintrag pro Tag im Änderungsprotokoll, in einem Aufruf (für „rückgängig“)
    const { error: logError } = await ctx.db.from("change_log").insert(
      rows.map((r) => ({
        user_id: ctx.userId,
        batch_id: ctx.batchId,
        actor: "ai",
        entity: "locations",
        entity_id: r.id,
        before: existing.get(r.day) ?? null,
        after: r,
        summary: `Land ${r.day}: ${code ? countryName(code) : "entfernt"}`,
      })),
    );
    if (logError) throw logError;
  }
  return { von: from, bis: to, land: code ? `${flag(code)} ${countryName(code)}` : null, geaenderte_tage: rows.length };
}

// ---------------------------------------------------------------------------
// Einstellungen, Kalender, Trainings-Wochenplan
// ---------------------------------------------------------------------------

/** Gleiche UUID wie in der App (src/lib/db.ts → stableId). */
function stableId(text: string): string {
  const hash = createHash("sha256").update(text).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function getSettingValue<T>(ctx: Ctx, key: string): Promise<T | null> {
  const { data, error } = await ctx.db
    .from("user_settings")
    .select("value, updated_at")
    .eq("user_id", ctx.userId)
    .eq("key", key)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error?.code === "PGRST205" || error?.code === "42P01") {
    throw new Error("Einstellungen sind noch nicht eingerichtet: supabase/migrations/0006_settings_archive_plan.sql in Supabase ausführen.");
  }
  if (error) throw error;
  return (data?.[0]?.value as T) ?? null;
}

/** Termine pro Tag aus den verbundenen Kalendern (null, wenn keine verbunden oder Fehler). */
async function calendarByDay(ctx: Ctx, days: string[]) {
  try {
    const sources = (await getSettingValue<{ sources?: CalendarSource[] }>(ctx, "calendars"))?.sources ?? [];
    if (sources.length === 0) return null;
    const { events } = await loadEvents(sources.slice(0, 5), days[0], days[days.length - 1]);
    return eventsByDay(events, days);
  } catch {
    return null;
  }
}

type PlanEntry = { kind: string; emoji?: string | null; exercises: WorkoutRow["exercises"] };
type TrainingPlan = Partial<Record<string, PlanEntry>>;
const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const PLAN_WEEKS = 12;

function isoWeekdayOf(day: string): number {
  const d = new Date(`${day}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export async function getTrainingPlan(ctx: Ctx) {
  const plan = (await getSettingValue<TrainingPlan>(ctx, "training_plan")) ?? {};
  const custom = (await getSettingValue<CustomTraining[]>(ctx, CUSTOM_TRAININGS_KEY)) ?? [];
  return {
    eigene_trainings: custom.map((t) => ({ name: t.name, uebungen: t.exercises.map((e) => e.name) })),
    wochenplan: WEEKDAYS.map((name, i) => {
      const e = plan[String(i + 1)];
      return { wochentag: name, training: e ? `${e.emoji || trainingKind(e.kind).emoji} ${trainingKind(e.kind).label}` : null };
    }),
    hinweis: "Plan-Trainings werden für die nächsten 12 Wochen automatisch eingetragen.",
  };
}

/** Wochentag im Plan setzen (kind = null entfernt ihn) und die nächsten Wochen anpassen. */
export async function setTrainingPlanDay(ctx: Ctx, weekday: number, kind: string | null) {
  const before = (await getSettingValue<TrainingPlan>(ctx, "training_plan")) ?? {};
  const plan: TrainingPlan = { ...before };
  const picked = kind ? await resolveTraining(ctx, kind) : null;
  if (picked) plan[String(weekday)] = { kind: picked.key, emoji: picked.emoji, exercises: picked.exercises };
  else delete plan[String(weekday)];

  const stamp = now();
  const settingId = stableId(`${ctx.userId}:setting:training_plan`);
  const { data: oldRows } = await ctx.db.from("user_settings").select("*").eq("id", settingId).limit(1);
  const settingRow = { id: settingId, user_id: ctx.userId, key: "training_plan", value: plan, updated_at: stamp, deleted_at: null };
  const { error } = await ctx.db.from("user_settings").upsert(settingRow);
  if (error) throw error;
  const oldRow = oldRows?.[0] ? { ...oldRows[0] } : null;
  if (oldRow) delete oldRow.synced_at;
  await ctx.log("user_settings", settingId, oldRow, settingRow, `Wochenplan ${WEEKDAYS[weekday - 1]}`);

  // künftige Tage anpassen (wie in der App)
  const t = todayIn();
  const from = addDays(t, 1);
  const to = addDays(t, PLAN_WEEKS * 7 - 1);
  const { data: rows, error: readError } = await ctx.db
    .from("workouts")
    .select("*")
    .eq("user_id", ctx.userId)
    .gte("day", t)
    .lte("day", to);
  if (readError) throw readError;
  const all = rows as (WorkoutRow & { from_plan?: boolean })[];
  const live = new Set(all.filter((w) => !w.deleted_at).map((w) => w.day));
  const byStableId = new Map(all.map((w) => [w.id, w]));
  const changes: Record<string, unknown>[] = [];
  for (const w of all) {
    if (w.deleted_at || !w.from_plan || w.done || w.day < from || isoWeekdayOf(w.day) !== weekday) continue;
    changes.push(picked ? { ...w, kind: picked.key, emoji: picked.emoji, exercises: picked.exercises, updated_at: stamp } : { ...w, deleted_at: stamp, updated_at: stamp });
  }
  if (picked) {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (isoWeekdayOf(d) !== weekday || live.has(d)) continue;
      const id = stableId(`${ctx.userId}:plan:${d}`);
      const old = byStableId.get(id);
      if (old && !old.from_plan) continue; // vom Nutzer entfernt
      changes.push({ id, user_id: ctx.userId, day: d, kind: picked.key, emoji: picked.emoji, done: false, exercises: picked.exercises, note: null, from_plan: true, updated_at: stamp, deleted_at: null });
    }
  }
  for (const c of changes) delete c.synced_at;
  if (changes.length) {
    const { error: upError } = await ctx.db.from("workouts").upsert(changes);
    if (upError) throw upError;
    const byId = new Map(all.map((w) => [w.id, w]));
    for (const c of changes) {
      const old = byId.get(c.id as string);
      const oldClean = old ? { ...old } : null;
      if (oldClean) delete (oldClean as Record<string, unknown>).synced_at;
      await ctx.log("workouts", c.id as string, oldClean, c, `Plan-Training ${c.day as string}`);
    }
  }
  return { ...(await getTrainingPlan(ctx)), angepasste_tage: changes.length };
}

// ---------------------------------------------------------------------------
// Rückgängig
// ---------------------------------------------------------------------------

/** Macht den letzten KI-Aufruf (alle Änderungen eines Batches) rückgängig. */
export async function undoLast(userId: string) {
  const db = getAdmin();
  const { data: last, error } = await db
    .from("change_log")
    .select("batch_id")
    .eq("user_id", userId)
    .eq("actor", "ai")
    .is("undone_at", null)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!last) return { rueckgaengig: 0, hinweis: "Es gibt keine KI-Änderung, die rückgängig gemacht werden kann." };

  const { data: entries, error: e2 } = await db
    .from("change_log")
    .select("*")
    .eq("user_id", userId)
    .eq("batch_id", last.batch_id)
    .order("id", { ascending: false });
  if (e2) throw e2;

  const problems: string[] = [];
  for (const entry of entries ?? []) {
    const table = entry.entity as string;
    const stamp = now();
    if (entry.before === null) {
      // war neu angelegt -> löschen
      const { error } = await db.from(table).update({ deleted_at: stamp, updated_at: stamp }).eq("user_id", userId).eq("id", entry.entity_id);
      if (error) problems.push(`${entry.summary}: ${error.message}`);
    } else {
      const restored: Record<string, unknown> = { ...(entry.before as Record<string, unknown>), updated_at: stamp };
      delete restored.synced_at;
      let { error } = await db.from(table).upsert(restored);
      if (error?.code === UNIQUE_VIOLATION && table === "tasks") {
        // Alter Platz inzwischen belegt -> ins Backlog
        ({ error } = await db.from(table).upsert({ ...restored, day: null, slot: null }));
        problems.push(`${entry.summary}: alter Platz belegt, liegt jetzt im Backlog`);
      }
      if (error) problems.push(`${entry.summary}: ${error.message}`);
    }
  }
  await db.from("change_log").update({ undone_at: now() }).eq("user_id", userId).eq("batch_id", last.batch_id);
  return {
    rueckgaengig: entries?.length ?? 0,
    aenderungen: (entries ?? []).map((e) => e.summary),
    probleme: problems.length ? problems : undefined,
  };
}

// ---------------------------------------------------------------------------
// Projekte mit Meilensteinen und Terminen
// ---------------------------------------------------------------------------

interface ProjectRow {
  id: string;
  user_id: string;
  name: string;
  emoji: string;
  note: string | null;
  archived_at: string | null;
  updated_at: string;
  deleted_at: string | null;
}

interface ProjectItemRow {
  id: string;
  user_id: string;
  project_id: string;
  kind: "milestone" | "event";
  title: string;
  day: string;
  time: string | null;
  done: boolean;
  updated_at: string;
  deleted_at: string | null;
}

const ITEM_EMOJI = { milestone: "🏁", event: "📅" } as const;
const MISSING_PROJECTS = "Projekte sind noch nicht eingerichtet: supabase/migrations/0007_projects.sql, 0010_task_milestones.sql und 0011_note_milestones.sql in Supabase ausführen.";

function projectsError(error: { code?: string } | null) {
  if (error?.code === "PGRST205" || error?.code === "42P01" || error?.code === "PGRST204" || error?.code === "42703") return new Error(MISSING_PROJECTS);
  return error;
}

export type ProjectItemView = ReturnType<typeof itemView>;

function itemView(i: ProjectItemRow, p?: ProjectRow) {
  return {
    id: i.id,
    art: i.kind === "milestone" ? `${ITEM_EMOJI.milestone} Meilenstein` : `${ITEM_EMOJI.event} Termin`,
    titel: i.title,
    tag: i.day,
    zeit: i.time ?? undefined,
    erreicht: i.kind === "milestone" ? i.done : undefined,
    projekt: p ? `${p.emoji} ${p.name}` : undefined,
  };
}

async function getProjectRow(ctx: Ctx, id: string): Promise<ProjectRow> {
  const { data, error } = await ctx.db.from("projects").select("*").eq("user_id", ctx.userId).eq("id", id).is("deleted_at", null).maybeSingle();
  const err = projectsError(error);
  if (err) throw err;
  if (!data) throw new Error(`Projekt ${id} nicht gefunden.`);
  return data as ProjectRow;
}

/** Meilenstein laden; mit projectId muss er in diesem Projekt liegen. */
async function getMilestone(ctx: Ctx, id: string, projectId?: string | null): Promise<ProjectItemRow> {
  const { data, error } = await ctx.db.from("project_items").select("*").eq("user_id", ctx.userId).eq("id", id).is("deleted_at", null).maybeSingle();
  const err = projectsError(error);
  if (err) throw err;
  if (!data) throw new Error(`Meilenstein ${id} nicht gefunden.`);
  const item = data as ProjectItemRow;
  if (item.kind !== "milestone") throw new Error(`„${item.title}“ ist ein Termin, kein Meilenstein.`);
  if (projectId && item.project_id !== projectId) throw new Error(`Der Meilenstein „${item.title}“ gehört zu einem anderen Projekt.`);
  return item;
}

async function activeProjects(ctx: Ctx): Promise<ProjectRow[]> {
  const { data, error } = await ctx.db.from("projects").select("*").eq("user_id", ctx.userId).is("deleted_at", null).is("archived_at", null).order("name");
  const err = projectsError(error);
  if (err) throw err;
  return (data ?? []) as ProjectRow[];
}

export async function projectItemsBetween(ctx: Ctx, from: string, to: string) {
  const projects = new Map((await activeProjects(ctx)).map((p) => [p.id, p]));
  const { data, error } = await ctx.db
    .from("project_items")
    .select("*")
    .eq("user_id", ctx.userId)
    .is("deleted_at", null)
    .gte("day", from)
    .lte("day", to)
    .order("day");
  const err = projectsError(error);
  if (err) throw err;
  return ((data ?? []) as ProjectItemRow[]).filter((i) => projects.has(i.project_id)).map((i) => itemView(i, projects.get(i.project_id)));
}

export async function listProjects(ctx: Ctx) {
  const projects = await activeProjects(ctx);
  const ids = projects.map((p) => p.id);
  const today = todayIn();
  const [{ data: tasks }, { data: items }] = await Promise.all([
    ids.length ? ctx.db.from("tasks").select("project_id, status").eq("user_id", ctx.userId).is("deleted_at", null).in("project_id", ids) : { data: [] },
    ids.length
      ? ctx.db.from("project_items").select("*").eq("user_id", ctx.userId).is("deleted_at", null).in("project_id", ids).gte("day", today).order("day")
      : { data: [] },
  ]);
  return projects.map((p) => {
    const t = (tasks ?? []).filter((x) => x.project_id === p.id);
    const next = ((items ?? []) as ProjectItemRow[]).find((i) => i.project_id === p.id && !i.done);
    return {
      id: p.id,
      projekt: `${p.emoji} ${p.name}`,
      aufgaben_offen: t.filter((x) => x.status === "open").length,
      aufgaben_erledigt: t.filter((x) => x.status === "done").length,
      naechster_termin: next ? itemView(next) : undefined,
    };
  });
}

export async function projectDetail(ctx: Ctx, id: string) {
  const p = await getProjectRow(ctx, id);
  const [{ data: items, error: e1 }, { data: tasks, error: e2 }, { data: notes, error: e3 }] = await Promise.all([
    ctx.db.from("project_items").select("*").eq("user_id", ctx.userId).eq("project_id", id).is("deleted_at", null).order("day"),
    ctx.db.from("tasks").select("*").eq("user_id", ctx.userId).eq("project_id", id).is("deleted_at", null),
    ctx.db.from("notes").select("*").eq("user_id", ctx.userId).eq("project_id", id).is("deleted_at", null).order("day", { ascending: false }).limit(50),
  ]);
  for (const e of [e1, e2, e3]) if (e) throw projectsError(e);
  return {
    id: p.id,
    projekt: `${p.emoji} ${p.name}`,
    archiviert: Boolean(p.archived_at),
    meilensteine_und_termine: ((items ?? []) as ProjectItemRow[]).map((i) => {
      const own = ((tasks ?? []) as TaskRow[]).filter((t) => t.milestone_id === i.id);
      return {
        ...itemView(i),
        aufgaben: own.length ? `${own.filter((t) => t.status === "done").length} / ${own.length} erledigt` : undefined,
      };
    }),
    aufgaben: await taskViews(ctx, (tasks ?? []) as TaskRow[]),
    notizen: (notes ?? [])
      .filter((n) => !n.archived_at)
      .map((n) => ({ id: n.id, tag: n.day, meilenstein_id: n.milestone_id ?? undefined, auszug: String(n.content).slice(0, 300) })),
  };
}

export async function createProject(ctx: Ctx, name: string, emoji?: string) {
  const row: ProjectRow = {
    id: crypto.randomUUID(),
    user_id: ctx.userId,
    name: name.trim().slice(0, 80),
    emoji: emoji?.trim() || "📁",
    note: null,
    archived_at: null,
    updated_at: now(),
    deleted_at: null,
  };
  const { error } = await ctx.db.from("projects").insert(row);
  const err = projectsError(error);
  if (err) throw err;
  await ctx.log("projects", row.id, null, row, `Projekt angelegt: ${row.name}`);
  return { id: row.id, projekt: `${row.emoji} ${row.name}` };
}

export async function updateProject(ctx: Ctx, id: string, changes: { name?: string; emoji?: string; archived?: boolean }) {
  const before = await getProjectRow(ctx, id);
  const patch: Partial<ProjectRow> = { updated_at: now() };
  if (changes.name?.trim()) patch.name = changes.name.trim().slice(0, 80);
  if (changes.emoji?.trim()) patch.emoji = changes.emoji.trim();
  if (changes.archived !== undefined) patch.archived_at = changes.archived ? now() : null;
  const { data, error } = await ctx.db.from("projects").update(patch).eq("user_id", ctx.userId).eq("id", id).select("*").single();
  if (error) throw error;
  await ctx.log("projects", id, before, data, `Projekt geändert: ${before.name}`);
  return { id, projekt: `${data.emoji} ${data.name}`, archiviert: Boolean(data.archived_at) };
}

export async function addProjectItem(
  ctx: Ctx,
  projectId: string,
  kind: "milestone" | "event",
  title: string,
  day: string,
  time: string | null,
) {
  const p = await getProjectRow(ctx, projectId);
  const row: ProjectItemRow = {
    id: crypto.randomUUID(),
    user_id: ctx.userId,
    project_id: projectId,
    kind,
    title: title.trim().slice(0, 200),
    day,
    time: kind === "event" ? time : null,
    done: false,
    updated_at: now(),
    deleted_at: null,
  };
  const { error } = await ctx.db.from("project_items").insert(row);
  if (error) throw error;
  await ctx.log("project_items", row.id, null, row, `${kind === "milestone" ? "Meilenstein" : "Termin"} angelegt: ${row.title}`);
  return itemView(row, p);
}

export async function updateProjectItem(
  ctx: Ctx,
  id: string,
  changes: { title?: string; day?: string; time?: string | null; done?: boolean; remove?: boolean },
) {
  const { data: before, error: e0 } = await ctx.db.from("project_items").select("*").eq("user_id", ctx.userId).eq("id", id).is("deleted_at", null).maybeSingle();
  if (e0) throw projectsError(e0);
  if (!before) throw new Error(`Eintrag ${id} nicht gefunden.`);
  const patch: Partial<ProjectItemRow> = { updated_at: now() };
  if (changes.remove) patch.deleted_at = now();
  if (changes.title?.trim()) patch.title = changes.title.trim().slice(0, 200);
  if (changes.day) patch.day = changes.day;
  if (changes.time !== undefined && before.kind === "event") patch.time = changes.time;
  if (changes.done !== undefined) patch.done = changes.done;
  const { data, error } = await ctx.db.from("project_items").update(patch).eq("user_id", ctx.userId).eq("id", id).select("*").single();
  if (error) throw error;
  await ctx.log("project_items", id, before, data, `${changes.remove ? "Entfernt" : "Geändert"}: ${before.title}`);
  return changes.remove ? { entfernt: before.title } : itemView(data as ProjectItemRow);
}

/**
 * projectId undefined = Projekt behalten (nur Meilenstein ändern). Ein Meilenstein bringt sein
 * Projekt mit; ohne Meilenstein wird eine bisherige Zuordnung gelöst.
 */
async function resolveAssignment(ctx: Ctx, projectId: string | null | undefined, milestoneId: string | null | undefined) {
  if (projectId === undefined && milestoneId === undefined) throw new Error("project_id oder milestone_id angeben.");
  if (projectId === null && milestoneId) throw new Error("Mit milestone_id kann project_id nicht null sein.");
  if (milestoneId) projectId = (await getMilestone(ctx, milestoneId, projectId)).project_id;
  else if (projectId) await getProjectRow(ctx, projectId);
  return {
    patch: { ...(projectId !== undefined ? { project_id: projectId } : {}), milestone_id: milestoneId ?? null },
    text: milestoneId ? "einem Meilenstein zugeordnet" : projectId ? "einem Projekt zugeordnet" : projectId === null ? "aus Projekt gelöst" : "vom Meilenstein gelöst",
  };
}

export async function assignProject(
  ctx: Ctx,
  target: { taskId?: string; noteId?: string },
  projectId: string | null | undefined,
  milestoneId?: string | null,
) {
  const { patch, text } = await resolveAssignment(ctx, projectId, milestoneId);
  const table = target.taskId ? "tasks" : "notes";
  const id = target.taskId ?? target.noteId;
  if (!id) throw new Error("task_id oder note_id angeben.");
  const { data: before, error: e0 } = await ctx.db.from(table).select("*").eq("user_id", ctx.userId).eq("id", id).is("deleted_at", null).maybeSingle();
  if (e0) throw e0;
  if (!before) throw new Error(`${table === "tasks" ? "Aufgabe" : "Notiz"} ${id} nicht gefunden.`);
  const { data, error } = await ctx.db.from(table).update({ ...patch, updated_at: now() }).eq("user_id", ctx.userId).eq("id", id).select("*").single();
  const err = projectsError(error);
  if (err) throw err;
  await ctx.log(table, id, before, data, `${table === "tasks" ? `Aufgabe „${before.title}“` : "Notiz"} ${text}`);
  return { id, projekt_id: data.project_id ?? null, meilenstein_id: data.milestone_id ?? null };
}
