import "server-only";
import { z } from "zod";
import * as data from "./data";

/**
 * Die KI-Werkzeuge – einmal definiert, genutzt vom Claude-Connector (MCP)
 * und vom Chat in der App.
 */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum im Format JJJJ-MM-TT");
const size = z.enum(["S", "M", "L"]);
const id = z.string().uuid();

export const INSTRUCTIONS = `El Mañana ist die Tagesplanung des Nutzers: pro Tag höchstens 3 Hauptaufgaben ("3 Main Tasks"), dazu Notizen mit Themen.
Regeln:
- Ein Tag hat max. 3 Aufgaben. Was nicht passt, gehört ins Backlog (day = null).
- Größen: S = klein (unter 1 Std.), M = mittel (ca. halber Tag), L = groß (fast ganzer Tag). Schätze fehlende Größen selbst und setze sie mit update_task.
- Beim Verteilen: an einem Tag höchstens eine L-Aufgabe, große Aufgaben eher früh in der Woche, Wochenenden nur auf ausdrücklichen Wunsch.
- Starte meist mit get_overview. Verwende die IDs aus den Antworten.
- Fasse am Ende kurz zusammen, was du geändert hast. Mit undo_last_change lässt sich der letzte Aufruf rückgängig machen.`;

export interface ToolDef<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  /** true = ändert Daten (für die Anzeige im Chat und zum Neuladen) */
  writes: boolean;
  run: (userId: string, input: z.infer<S>) => Promise<unknown>;
}

function tool<S extends z.ZodObject>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

/** Jeder Aufruf bekommt einen eigenen Batch (für „rückgängig“). */
const withCtx =
  <I, T>(fn: (ctx: data.Ctx, input: I) => Promise<T>) =>
  (userId: string, input: I) =>
    fn(new data.Ctx(userId), input);

export const TOOLS = [
  tool({
    name: "get_overview",
    title: "Überblick",
    description:
      "Überblick für einen Tag: die ganze Woche (Mo–So) mit Aufgaben und freien Plätzen, offene Aufgaben aus der Vorwoche und das Backlog. Ohne Datum = heute.",
    inputSchema: z.object({ date: date.optional().describe("Bezugstag, Standard: heute") }),
    writes: false,
    run: withCtx((ctx, { date: d }) => data.overview(ctx, d ?? data.todayIn())),
  }),
  tool({
    name: "get_week",
    title: "Woche anzeigen",
    description: "Alle Tage (Mo–So) der Woche, in der das Datum liegt, mit Aufgaben und freien Plätzen.",
    inputSchema: z.object({ date }),
    writes: false,
    run: withCtx((ctx, { date: d }) => data.week(ctx, d)),
  }),
  tool({
    name: "list_tasks",
    title: "Aufgaben auflisten",
    description: "Aufgaben in einem Zeitraum, optional nur offene/erledigte, optional mit Backlog.",
    inputSchema: z.object({
      from: date,
      to: date,
      status: z.enum(["open", "done", "all"]).default("all"),
      include_backlog: z.boolean().default(false),
    }),
    writes: false,
    run: withCtx(async (ctx, { from, to, status, include_backlog }) => {
      const tasks = (await data.tasksBetween(ctx, from, to)).filter((t) => status === "all" || t.status === status);
      return {
        aufgaben: tasks.map(data.view),
        backlog: include_backlog ? (await data.backlog(ctx)).map(data.view) : undefined,
      };
    }),
  }),
  tool({
    name: "find_free_slots",
    title: "Freie Plätze finden",
    description: "Freie Aufgaben-Plätze pro Tag in einem Zeitraum (max. 3 pro Tag). Wochenenden standardmäßig ausgelassen.",
    inputSchema: z.object({ from: date, to: date, include_weekends: z.boolean().default(false) }),
    writes: false,
    run: withCtx((ctx, { from, to, include_weekends }) => data.freeSlots(ctx, from, to, include_weekends)),
  }),
  tool({
    name: "create_task",
    title: "Aufgabe anlegen",
    description:
      "Neue Aufgabe. Mit day auf einen Tag (erster freier Platz), ohne day ins Backlog. Ist der Tag voll, landet sie im Backlog.",
    inputSchema: z.object({
      title: z.string().min(1).max(300),
      day: date.nullable().optional(),
      size: size.optional(),
    }),
    writes: true,
    run: withCtx((ctx, { title, day, size: s }) => data.createTask(ctx, title, day ?? null, s ?? null)),
  }),
  tool({
    name: "update_task",
    title: "Aufgabe ändern",
    description: "Titel umformulieren, Größe (S/M/L) setzen oder Status ändern (open/done).",
    inputSchema: z.object({
      id,
      title: z.string().min(1).max(300).optional(),
      size: size.nullable().optional(),
      status: z.enum(["open", "done"]).optional(),
    }),
    writes: true,
    run: withCtx((ctx, { id: taskId, title, size: s, status }) => data.updateTask(ctx, taskId, { title, size: s, status })),
  }),
  tool({
    name: "move_task",
    title: "Aufgabe verschieben",
    description:
      "Aufgabe auf einen anderen Tag legen (erster freier Platz) oder mit day = null ins Backlog. Fehler, wenn der Tag schon 3 Aufgaben hat.",
    inputSchema: z.object({ id, day: date.nullable() }),
    writes: true,
    run: withCtx((ctx, { id: taskId, day }) => data.moveTask(ctx, taskId, day)),
  }),
  tool({
    name: "delete_task",
    title: "Aufgabe löschen",
    description: "Aufgabe löschen (z. B. nach dem Zusammenfassen mehrerer Aufgaben zu einer).",
    inputSchema: z.object({ id }),
    writes: true,
    run: withCtx((ctx, { id: taskId }) => data.deleteTask(ctx, taskId)),
  }),
  tool({
    name: "search_notes",
    title: "Notizen durchsuchen",
    description:
      "Notizen nach Text und/oder Thema durchsuchen, optional in einem Zeitraum. Ohne Suchbegriff: neueste Notizen. Nutze das für Fragen wie „was haben wir zu X entschieden?“.",
    inputSchema: z.object({
      query: z.string().optional(),
      topic: z.string().optional(),
      from: date.optional(),
      to: date.optional(),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    writes: false,
    run: withCtx((ctx, args) => data.searchNotes(ctx, args)),
  }),
  tool({
    name: "add_note",
    title: "Notiz anlegen",
    description: "Neue Notiz an einem Tag, optional mit Thema (wird angelegt, falls neu). Z. B. für Zusammenfassungen.",
    inputSchema: z.object({ day: date, content: z.string().min(1).max(20000), topic: z.string().max(100).optional() }),
    writes: true,
    run: withCtx((ctx, { day, content, topic }) => data.addNote(ctx, day, content, topic)),
  }),
  tool({
    name: "undo_last_change",
    title: "Rückgängig",
    description:
      "Macht den letzten Werkzeug-Aufruf der KI rückgängig, der etwas geändert hat. Mehrfach aufrufen geht weiter zurück.",
    inputSchema: z.object({}),
    writes: true,
    run: (userId) => data.undoLast(userId),
  }),
] as unknown as ToolDef[];
