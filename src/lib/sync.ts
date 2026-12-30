import type { RealtimeChannel } from "@supabase/supabase-js";
import { db, nowIso, SYNC_TABLES, type SyncTable, type Task } from "./db";
import { getSupabase } from "./supabase/client";

/**
 * Synchronisation lokale Datenbank <-> Supabase (siehe SPEC.md, 2.1).
 *
 * push:  alle Zeilen mit dirty = 1 hochladen (Bilder zuerst in den Storage).
 * pull:  alle Zeilen mit synced_at > Cursor holen; lokale, neuere Änderungen gewinnen.
 * Auslöser: lokale Änderung (entprellt), online/Fokus, Realtime-Ereignis, Intervall.
 */

const BUCKET = "note-images";
const PULL_OVERLAP_MS = 5_000; // gegen Transaktionen, die verspätet committen
const UNIQUE_VIOLATION = "23505";

// Reihenfolge wegen Fremdschlüsseln: Themen vor Notizen vor Bildern.
const PUSH_ORDER: SyncTable[] = ["topics", "projects", "project_items", "notes", "note_images", "tasks", "workouts", "meditations", "locations", "user_settings"];

// Tabellen aus späteren Migrationen: fehlen sie auf dem Server noch, wird nur diese Tabelle übersprungen.
const OPTIONAL_TABLES = new Set<SyncTable>(["workouts", "meditations", "locations", "user_settings", "projects", "project_items"]);
const isMissingTable = (error: { code?: string } | null) => error?.code === "PGRST205" || error?.code === "42P01";

// Spalten aus späteren Migrationen: fehlen sie auf dem Server noch, werden sie beim Hochladen weggelassen.
const OPTIONAL_COLUMNS: Partial<Record<SyncTable, string[]>> = {
  notes: ["archived_at", "project_id", "links", "milestone_id"],
  workouts: ["from_plan", "emoji"],
  tasks: ["project_id", "deadline", "links", "milestone_id", "topic_id"],
};
const isMissingColumn = (error: { code?: string } | null) => error?.code === "PGRST204" || error?.code === "42703";
const missingColumns = new Set<SyncTable>();

function withoutOptionalColumns(table: SyncTable, row: Record<string, unknown>) {
  if (!missingColumns.has(table)) return row;
  const copy = { ...row };
  for (const col of OPTIONAL_COLUMNS[table] ?? []) delete copy[col];
  return copy;
}

export type SyncStatus = "idle" | "syncing" | "offline" | "error";

type Listener = (status: SyncStatus, notice?: string) => void;
const listeners = new Set<Listener>();
let status: SyncStatus = "idle";

function emit(next: SyncStatus, notice?: string) {
  status = next;
  listeners.forEach((l) => l(status, notice));
}

export function onSyncStatus(listener: Listener): () => void {
  listeners.add(listener);
  listener(status);
  return () => listeners.delete(listener);
}

let userId: string | null = null;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Sync bald ausführen (mehrere Aufrufe kurz hintereinander werden zusammengefasst). */
export function requestSync(delayMs = 800) {
  if (!userId) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delayMs);
}

export async function syncNow(): Promise<void> {
  if (!userId) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        emit("offline");
        return;
      }
      emit("syncing");
      try {
        // Nie ohne gültige Anmeldung abgleichen: der Server würde Änderungen still verwerfen.
        const { data } = await getSupabase().auth.getSession();
        if (!data.session) {
          emit("offline");
          return;
        }
        const notice = await push();
        await pull();
        emit("idle", notice);
      } catch (err) {
        console.error("Sync fehlgeschlagen", err);
        emit(navigator.onLine ? "error" : "offline");
        return;
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

// ---------------------------------------------------------------------------
// Push
// ---------------------------------------------------------------------------

/** Lokale Felder entfernen, die es in Supabase nicht gibt. */
function toRemote<T extends { dirty?: number }>(row: T): Omit<T, "dirty"> {
  const rest: Partial<T> = { ...row };
  delete rest.dirty;
  return rest as Omit<T, "dirty">;
}

/** Nach erfolgreichem Upload dirty zurücksetzen – aber nur, wenn die Zeile nicht inzwischen erneut geändert wurde. */
async function markClean(table: SyncTable, rows: { id: string; updated_at: string }[]) {
  await db.transaction("rw", db.table(table), async () => {
    for (const row of rows) {
      const current = await db.table(table).get(row.id);
      if (current && current.updated_at === row.updated_at) {
        await db.table(table).update(row.id, { dirty: 0 });
      }
    }
  });
}

async function uploadPendingImages() {
  const supabase = getSupabase();
  const pending = await db.image_blobs.where("uploaded").equals(0).toArray();
  for (const img of pending) {
    const meta = await db.note_images.get(img.id);
    if (!meta) continue;
    if (!meta.deleted_at) {
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(meta.storage_path, img.blob, { upsert: true, contentType: img.blob.type || undefined });
      if (error) throw error;
    }
    await db.image_blobs.update(img.id, { uploaded: 1 });
  }
}

async function push(): Promise<string | undefined> {
  const supabase = getSupabase();
  let notice: string | undefined;

  await uploadPendingImages();

  for (const table of PUSH_ORDER) {
    let rows = await db.table(table).where("dirty").equals(1).toArray();
    // Bilder erst hochladen, wenn die Datei im Storage liegt.
    if (table === "note_images") {
      const waiting = new Set(
        (await db.image_blobs.where("uploaded").equals(0).primaryKeys()) as string[],
      );
      rows = rows.filter((r) => !waiting.has(r.id));
    }
    if (rows.length === 0) continue;

    if (table === "tasks") {
      notice = await pushTasks(rows as Task[]);
      continue;
    }

    const upload = () => supabase.from(table).upsert(rows.map((r) => withoutOptionalColumns(table, toRemote(r))));
    let { error } = await upload();
    if (error && isMissingColumn(error) && OPTIONAL_COLUMNS[table] && !missingColumns.has(table)) {
      missingColumns.add(table);
      ({ error } = await upload());
    }
    if (error && OPTIONAL_TABLES.has(table) && isMissingTable(error)) continue;
    if (error) throw error;
    await markClean(table, rows);
  }
  return notice;
}

/**
 * Aufgaben einzeln hochladen, damit die 3-Aufgaben-Regel pro Zeile geprüft werden kann.
 * Zuerst Aufgaben, die einen Slot freigeben (Backlog/gelöscht), dann die übrigen.
 * Ist ein Slot auf dem Server schon belegt (anderes Gerät war schneller),
 * wird die Aufgabe ins Backlog verschoben.
 */
async function pushTasks(rows: Task[]): Promise<string | undefined> {
  const supabase = getSupabase();
  const freeing = (t: Task) => t.day === null || t.deleted_at !== null;
  const ordered = [...rows.filter(freeing), ...rows.filter((t) => !freeing(t))];

  let pending = ordered;
  const moved: string[] = [];

  // Mehrere Durchgänge: ein Slot kann durch eine spätere Zeile frei werden.
  for (let pass = 0; pass < 3 && pending.length > 0; pass++) {
    const failed: Task[] = [];
    for (const row of pending) {
      let { error } = await supabase.from("tasks").upsert(withoutOptionalColumns("tasks", toRemote(row)));
      if (error && isMissingColumn(error) && !missingColumns.has("tasks")) {
        missingColumns.add("tasks");
        ({ error } = await supabase.from("tasks").upsert(withoutOptionalColumns("tasks", toRemote(row))));
      }
      if (!error) {
        await markClean("tasks", [row]);
      } else if (error.code === UNIQUE_VIOLATION) {
        failed.push(row);
      } else {
        throw error;
      }
    }
    pending = failed;
  }

  for (const row of pending) {
    const backlogged: Task = { ...row, day: null, slot: null, position: Date.now(), updated_at: nowIso() };
    await db.tasks.put({ ...backlogged, dirty: 1 });
    const { error } = await supabase.from("tasks").upsert(withoutOptionalColumns("tasks", toRemote(backlogged)));
    if (error) throw error;
    await markClean("tasks", [backlogged]);
    moved.push(row.title);
  }

  if (moved.length === 0) return undefined;
  return moved.length === 1
    ? `Der Tag war schon voll: „${moved[0]}“ liegt jetzt im Backlog.`
    : `Der Tag war schon voll: ${moved.length} Aufgaben liegen jetzt im Backlog.`;
}

// ---------------------------------------------------------------------------
// Pull
// ---------------------------------------------------------------------------

function cursorKey(table: SyncTable) {
  return `cursor:${userId}:${table}`;
}

async function pull() {
  const supabase = getSupabase();
  for (const table of SYNC_TABLES) {
    // Zeitstempel als Millisekunden vergleichen: Postgres liefert "+00:00" und Mikrosekunden.
    const cursorMs = Number((await db.meta.get(cursorKey(table)))?.value ?? 0);
    const since = new Date(Math.max(0, cursorMs - PULL_OVERLAP_MS)).toISOString();

    const pageSize = 1000;
    let from = 0;
    let maxSynced = cursorMs;
    for (;;) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .gt("synced_at", since)
        .order("synced_at", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error && OPTIONAL_TABLES.has(table) && isMissingTable(error)) break;
      if (error) throw error;
      if (!data || data.length === 0) break;

      await db.transaction("rw", db.table(table), async () => {
        for (const remote of data) {
          const { synced_at, ...row } = remote as { synced_at: string; id: string; updated_at: string };
          maxSynced = Math.max(maxSynced, Date.parse(synced_at));
          const local = await db.table(table).get(row.id);
          // Lokal noch nicht hochgeladene, neuere Änderung behalten.
          if (local?.dirty === 1 && Date.parse(local.updated_at) > Date.parse(row.updated_at)) continue;
          await db.table(table).put({ ...row, dirty: 0 });
        }
      });

      if (data.length < pageSize) break;
      from += pageSize;
    }
    await db.meta.put({ key: cursorKey(table), value: String(maxSynced) });
  }
}

// ---------------------------------------------------------------------------
// Bilder anzeigen
// ---------------------------------------------------------------------------

/** Liefert das Bild lokal; fehlt es, wird es einmal aus dem Storage geladen und zwischengespeichert. */
export async function loadImageBlob(id: string, storagePath: string): Promise<Blob | null> {
  const cached = await db.image_blobs.get(id);
  if (cached) return cached.blob;
  if (!navigator.onLine) return null;
  const { data, error } = await getSupabase().storage.from(BUCKET).download(storagePath);
  if (error || !data) return null;
  await db.image_blobs.put({ id, blob: data, uploaded: 1 });
  return data;
}

// ---------------------------------------------------------------------------
// Start / Stopp
// ---------------------------------------------------------------------------

let channels: RealtimeChannel[] = [];
let interval: ReturnType<typeof setInterval> | undefined;

const onOnline = () => void syncNow();
const onOffline = () => emit("offline");
const onVisible = () => {
  if (document.visibilityState === "visible") void syncNow();
};

/** Sync für einen angemeldeten Nutzer starten. Gibt eine Stopp-Funktion zurück. */
export function startSync(forUserId: string): () => void {
  userId = forUserId;
  const supabase = getSupabase();

  // Optionale Tabellen bekommen einen eigenen Kanal: fehlt die Tabelle auf dem Server,
  // scheitert nur dieser Kanal und nicht die Echtzeit-Updates der übrigen.
  const subscribe = (name: string, tables: SyncTable[]) => {
    const ch = supabase.channel(name);
    for (const table of tables) {
      ch.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `user_id=eq.${forUserId}` },
        () => requestSync(300),
      );
    }
    ch.subscribe();
    return ch;
  };
  channels = [
    subscribe(`sync:${forUserId}`, SYNC_TABLES.filter((t) => !OPTIONAL_TABLES.has(t))),
    ...[...OPTIONAL_TABLES].map((t) => subscribe(`sync:${forUserId}:${t}`, [t])),
  ];

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  interval = setInterval(() => void syncNow(), 60_000);

  void syncNow();

  return () => {
    userId = null;
    clearTimeout(timer);
    clearInterval(interval);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
    channels.forEach((ch) => void supabase.removeChannel(ch));
    channels = [];
  };
}

/** Beim Abmelden: lokale Daten löschen, damit der nächste Nutzer sie nicht sieht. */
export async function clearLocalData() {
  await db.transaction("rw", [...SYNC_TABLES.map((t) => db.table(t)), db.image_blobs, db.meta], async () => {
    for (const t of SYNC_TABLES) await db.table(t).clear();
    await db.image_blobs.clear();
    await db.meta.clear();
  });
}

export function currentSyncStatus(): SyncStatus {
  return status;
}
