import "server-only";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import * as data from "./data";
import { TRAINING_KINDS } from "@/lib/training";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum im Format JJJJ-MM-TT");
const size = z.enum(["S", "M", "L"]);
const id = z.string().uuid();
const links = z
  .array(z.object({ url: z.string().max(2000).regex(/^https?:\/\//i, "Nur http(s)-Adressen"), label: z.string().max(80).optional().describe("Kurzer Name für den Button") }))
  .max(20);

const INSTRUCTIONS = `El Mañana ist die Tagesplanung des Nutzers: pro Tag höchstens 3 Hauptaufgaben ("3 Main Tasks"), dazu Notizen. Aufgaben und Notizen können ein Thema haben (topic).
Regeln:
- Ein Tag hat max. 3 Aufgaben. Was nicht passt, gehört ins Backlog (day = null).
- Größen: S = klein (unter 1 Std.), M = mittel (ca. halber Tag), L = groß (fast ganzer Tag). Schätze fehlende Größen selbst und setze sie mit update_task.
- Beim Verteilen: an einem Tag höchstens eine L-Aufgabe, große Aufgaben eher früh in der Woche, Wochenenden nur auf ausdrücklichen Wunsch.
- Deadlines: Aufgaben können eine Deadline haben (create_task / update_task). Plane solche Aufgaben vor der Deadline ein und weise auf überfällige hin.
- Training: pro Tag ein Training (z. B. Joggen, Rücken, Brust, Beine, Ruhetag) mit Übungen. Es zählt nicht zu den 3 Aufgaben. Dazu pro Tag Meditation (ja/nein, Minuten). Abhaken (erledigt/meditiert) geht nur bis heute, planen auch für später. Außerdem pro Tag das Aufenthaltsland (auch für längere Zeiträume planbar). Wiederkehrende Trainings stehen im Wochenplan (get_training_plan / set_training_plan).
- Termine: get_week zeigt pro Tag die Termine aus den verbundenen Kalendern (nur lesend). Berücksichtige volle Tage beim Verteilen von Aufgaben.
- Notizen werden nicht gelöscht, sondern archiviert; search_notes mit archived = true sucht im Archiv. Mit update_note lassen sich Notizen bearbeiten, ergänzen, auf einen anderen Tag verschieben oder archivieren.
- Projekte (list_projects / get_project): Aufgaben und Notizen können einem Projekt zugeordnet sein (assign_project). Projekte haben Meilensteine 🏁 und Termine 📅 mit Datum (add_project_item); Aufgaben und Notizen können auch direkt an einem Meilenstein hängen (milestone_id bei create_task / add_note / update_note / assign_project). Sie erscheinen auch in get_week unter projekt_termine.
- Starte meist mit get_overview. Verwende die IDs aus den Antworten.
- Fasse am Ende kurz zusammen, was du geändert hast. Mit undo_last_change lässt sich der letzte Aufruf rückgängig machen.`;

/** Erzeugt den MCP-Handler für einen bestimmten Nutzer. */
export function mcpHandlerFor(userId: string) {
  // Jeder Werkzeug-Aufruf bekommt einen eigenen Batch (für "rückgängig").
  const run = async <T>(fn: (ctx: data.Ctx) => Promise<T>) => {
    try {
      const result = await fn(new data.Ctx(userId));
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text" as const, text: `Fehler: ${(e as Error).message}` }] };
    }
  };

  return createMcpHandler(
    (server) => {
      server.registerTool(
        "get_overview",
        {
          title: "Überblick",
          description:
            "Überblick für einen Tag: die ganze Woche (Mo–So) mit Aufgaben und freien Plätzen, offene Aufgaben aus der Vorwoche und das Backlog. Ohne Datum = heute.",
          inputSchema: z.object({ date: date.optional().describe("Bezugstag, Standard: heute") }),
        },
        ({ date: d }) => run((ctx) => data.overview(ctx, d ?? data.todayIn())),
      );

      server.registerTool(
        "get_week",
        {
          title: "Woche anzeigen",
          description: "Alle Tage (Mo–So) der Woche, in der das Datum liegt, mit Aufgaben, freien Plätzen, Training, Land und Terminen aus verbundenen Kalendern.",
          inputSchema: z.object({ date }),
        },
        ({ date: d }) => run((ctx) => data.week(ctx, d)),
      );

      server.registerTool(
        "list_tasks",
        {
          title: "Aufgaben auflisten",
          description: "Aufgaben in einem Zeitraum, optional nur offene/erledigte, optional mit Backlog.",
          inputSchema: z.object({
            from: date,
            to: date,
            status: z.enum(["open", "done", "all"]).default("all"),
            include_backlog: z.boolean().default(false),
          }),
        },
        ({ from, to, status, include_backlog }) =>
          run(async (ctx) => {
            const tasks = (await data.tasksBetween(ctx, from, to)).filter((t) => status === "all" || t.status === status);
            return {
              aufgaben: await data.taskViews(ctx, tasks),
              backlog: include_backlog ? await data.taskViews(ctx, await data.backlog(ctx)) : undefined,
            };
          }),
      );

      server.registerTool(
        "find_free_slots",
        {
          title: "Freie Plätze finden",
          description: "Freie Aufgaben-Plätze pro Tag in einem Zeitraum (max. 3 pro Tag). Wochenenden standardmäßig ausgelassen.",
          inputSchema: z.object({ from: date, to: date, include_weekends: z.boolean().default(false) }),
        },
        ({ from, to, include_weekends }) => run((ctx) => data.freeSlots(ctx, from, to, include_weekends)),
      );

      server.registerTool(
        "create_task",
        {
          title: "Aufgabe anlegen",
          description: "Neue Aufgabe. Mit day auf einen Tag (erster freier Platz), ohne day ins Backlog. Ist der Tag voll, landet sie im Backlog.",
          inputSchema: z.object({
            title: z.string().min(1).max(300),
            day: date.nullable().optional(),
            size: size.optional(),
            project_id: id.optional().describe("Projekt, zu dem die Aufgabe gehört"),
            milestone_id: id.optional().describe("Meilenstein, an dem die Aufgabe hängt (bringt sein Projekt mit)"),
            topic: z.string().max(100).optional().describe("Thema (dieselben Themen wie bei den Notizen)"),
            deadline: date.optional().describe("Bis wann die Aufgabe erledigt sein muss"),
            links: links.optional().describe("Links, werden als Buttons angezeigt (nicht in den Titel schreiben)"),
          }),
        },
        ({ title, day, size: s, project_id, milestone_id, topic, deadline, links: l }) =>
          run((ctx) => data.createTask(ctx, title, day ?? null, s ?? null, project_id ?? null, deadline ?? null, l, milestone_id ?? null, topic ?? null)),
      );

      server.registerTool(
        "update_task",
        {
          title: "Aufgabe ändern",
          description: "Titel umformulieren, Größe (S/M/L) setzen, Status ändern (open/done), Thema oder Deadline setzen (null entfernt sie).",
          inputSchema: z.object({
            id,
            title: z.string().min(1).max(300).optional(),
            size: size.nullable().optional(),
            status: z.enum(["open", "done"]).optional(),
            topic: z.string().max(100).nullable().optional().describe("Thema; null oder \"\" entfernt es"),
            deadline: date.nullable().optional().describe("Bis wann die Aufgabe erledigt sein muss; null entfernt die Deadline"),
            links: links.optional().describe("Ersetzt alle Links der Aufgabe; [] entfernt sie"),
          }),
        },
        ({ id: taskId, title, size: s, status, topic, deadline, links: l }) =>
          run((ctx) => data.updateTask(ctx, taskId, { title, size: s, status, topic, deadline, links: l })),
      );

      server.registerTool(
        "move_task",
        {
          title: "Aufgabe verschieben",
          description: "Aufgabe auf einen anderen Tag legen (erster freier Platz) oder mit day = null ins Backlog. Fehler, wenn der Tag schon 3 Aufgaben hat.",
          inputSchema: z.object({ id, day: date.nullable() }),
        },
        ({ id: taskId, day }) => run((ctx) => data.moveTask(ctx, taskId, day)),
      );

      server.registerTool(
        "delete_task",
        {
          title: "Aufgabe löschen",
          description: "Aufgabe löschen (z. B. nach dem Zusammenfassen mehrerer Aufgaben zu einer).",
          inputSchema: z.object({ id }),
        },
        ({ id: taskId }) => run((ctx) => data.deleteTask(ctx, taskId)),
      );

      server.registerTool(
        "search_notes",
        {
          title: "Notizen durchsuchen",
          description:
            "Notizen nach Text und/oder Thema durchsuchen, optional in einem Zeitraum. Ohne Suchbegriff: neueste Notizen. Nutze das für Fragen wie „was haben wir zu X entschieden?“.",
          inputSchema: z.object({
            query: z.string().optional(),
            topic: z.string().optional(),
            from: date.optional(),
            to: date.optional(),
            limit: z.number().int().min(1).max(200).default(50),
            archived: z.boolean().optional().describe("true = nur im Archiv suchen (archivierte Notizen)"),
          }),
        },
        (args) => run((ctx) => data.searchNotes(ctx, args)),
      );

      server.registerTool(
        "add_note",
        {
          title: "Notiz anlegen",
          description: "Neue Notiz an einem Tag, optional mit Thema (wird angelegt, falls neu). Z. B. für Zusammenfassungen.",
          inputSchema: z.object({
            day: date,
            content: z.string().min(1).max(20000),
            topic: z.string().max(100).optional(),
            project_id: id.optional().describe("Projekt, zu dem die Notiz gehört"),
            milestone_id: id.optional().describe("Meilenstein, an dem die Notiz hängt (bringt sein Projekt mit)"),
            links: links.optional().describe("Links, werden als Buttons angezeigt"),
          }),
        },
        ({ day, content, topic, project_id, milestone_id, links: l }) =>
          run((ctx) => data.addNote(ctx, day, content, topic, project_id ?? null, l, milestone_id ?? null)),
      );

      server.registerTool(
        "update_note",
        {
          title: "Notiz bearbeiten",
          description:
            "Bestehende Notiz ändern (ID aus search_notes): content ersetzt den ganzen Text, append hängt einen Absatz an. " +
            "topic setzt das Thema (\"\" oder null entfernt es), day verschiebt die Notiz auf einen anderen Tag, " +
            "project_id ordnet sie einem Projekt zu (null löst), milestone_id einem Meilenstein (null löst nur diesen), archived archiviert bzw. stellt wieder her. " +
            "Text nur ersetzen, wenn der Nutzer das will; sonst lieber append. Vor dem Ersetzen den aktuellen Text mit search_notes lesen.",
          inputSchema: z.object({
            id,
            content: z.string().max(20000).optional(),
            append: z.string().min(1).max(20000).optional(),
            topic: z.string().max(100).nullable().optional(),
            day: date.optional(),
            project_id: id.nullable().optional(),
            milestone_id: id.nullable().optional(),
            archived: z.boolean().optional(),
            links: links.optional().describe("Ersetzt alle Links der Notiz; [] entfernt sie"),
          }),
        },
        ({ id: noteId, ...changes }) => run((ctx) => data.updateNote(ctx, noteId, changes)),
      );

      server.registerTool(
        "list_trainings",
        {
          title: "Trainings anzeigen",
          description: "Trainings (eins pro Tag) in einem Zeitraum mit Übungen, Erledigt-Status und Zählung.",
          inputSchema: z.object({ from: date, to: date }),
        },
        ({ from, to }) => run((ctx) => data.listWorkouts(ctx, from, to)),
      );

      server.registerTool(
        "set_training",
        {
          title: "Training setzen",
          description: `Training für einen Tag eintragen oder ändern: Art wählen, als erledigt markieren, Notiz oder Übungen (mit geschafften Wiederholungen/Minuten und Gewicht in kg) setzen. Arten: ${TRAINING_KINDS.map((k) => k.label).join(", ")} – oder ein eigener Name; gespeicherte eigene Trainings (siehe get_training_plan) bringen ihre Übungen mit. Eine neue Art setzt die Übungen auf Vorschläge zurück.`,
          inputSchema: z.object({
            day: date,
            kind: z.string().min(1).max(60).optional(),
            done: z.boolean().optional(),
            note: z.string().max(2000).nullable().optional(),
            exercises: z
              .array(
                z.object({
                  name: z.string().min(1).max(80),
                  unit: z.enum(["reps", "min"]).describe("reps = Wiederholungen, min = Minuten"),
                  value: z.number().min(0).nullable().default(null),
                  weight: z.number().min(0).max(1000).nullable().optional().describe("Gewicht in kg; weglassen behält das eingetragene, null entfernt es"),
                }),
              )
              .max(30)
              .optional(),
          }),
        },
        ({ day, ...changes }) => run((ctx) => data.setWorkout(ctx, day, changes)),
      );

      server.registerTool(
        "delete_training",
        {
          title: "Training entfernen",
          description: "Training eines Tages entfernen.",
          inputSchema: z.object({ day: date }),
        },
        ({ day }) => run((ctx) => data.deleteWorkout(ctx, day)),
      );

      server.registerTool(
        "list_meditations",
        {
          title: "Meditation anzeigen",
          description: "An welchen Tagen im Zeitraum meditiert wurde (mit Minuten, falls mit dem Timer).",
          inputSchema: z.object({ from: date, to: date }),
        },
        ({ from, to }) =>
          run(async (ctx) => {
            const rows = await data.meditationsBetween(ctx, from, to);
            return {
              tage: rows.map((m) => ({ tag: m.day, meditiert: m.done, minuten: m.minutes })),
              tage_meditiert: rows.filter((m) => m.done).length,
            };
          }),
      );

      server.registerTool(
        "set_meditation",
        {
          title: "Meditation eintragen",
          description: "Für einen Tag (bis heute) eintragen, ob meditiert wurde, optional mit Minuten.",
          inputSchema: z.object({ day: date, done: z.boolean(), minutes: z.number().int().min(1).max(600).nullable().optional() }),
        },
        ({ day, done, minutes }) => run((ctx) => data.setMeditation(ctx, day, done, minutes)),
      );

      server.registerTool(
        "list_locations",
        {
          title: "Länder anzeigen",
          description: "In welchem Land der Nutzer an welchen Tagen ist/war: zusammenhängende Abschnitte und Tage pro Land.",
          inputSchema: z.object({ from: date, to: date }),
        },
        ({ from, to }) => run((ctx) => data.listLocations(ctx, from, to)),
      );

      server.registerTool(
        "set_location",
        {
          title: "Land eintragen",
          description:
            "Aufenthaltsland für einen Tag oder Zeitraum (max. 400 Tage) eintragen. country = ISO-Code (CH, DE, IT …) oder deutscher Name; null entfernt den Eintrag.",
          inputSchema: z.object({ from: date, to: date, country: z.string().min(2).max(60).nullable() }),
        },
        ({ from, to, country }) => run((ctx) => data.setLocations(ctx, from, to, country)),
      );

      server.registerTool(
        "get_training_plan",
        {
          title: "Trainings-Wochenplan anzeigen",
          description: "Wiederkehrende Trainings pro Wochentag (z. B. jeden Montag Rücken) und die gespeicherten eigenen Trainings.",
          inputSchema: z.object({}),
        },
        () => run((ctx) => data.getTrainingPlan(ctx)),
      );

      server.registerTool(
        "set_training_plan",
        {
          title: "Trainings-Wochenplan ändern",
          description:
            "Wiederkehrendes Training für einen Wochentag setzen (weekday 1 = Montag … 7 = Sonntag). kind = Art (z. B. Rücken, Joggen) oder null zum Entfernen. Passt die nächsten 12 Wochen an; erledigte und selbst geänderte Tage bleiben.",
          inputSchema: z.object({ weekday: z.number().int().min(1).max(7), kind: z.string().min(1).max(60).nullable() }),
        },
        ({ weekday, kind }) => run((ctx) => data.setTrainingPlanDay(ctx, weekday, kind)),
      );

      server.registerTool(
        "list_projects",
        {
          title: "Projekte anzeigen",
          description: "Aktive Projekte mit Emoji, Anzahl offener/erledigter Aufgaben und nächstem Meilenstein oder Termin.",
          inputSchema: z.object({}),
        },
        () => run((ctx) => data.listProjects(ctx)),
      );

      server.registerTool(
        "get_project",
        {
          title: "Projekt anzeigen",
          description: "Ein Projekt mit allen Meilensteinen, Terminen, Aufgaben und Notizen (Auszüge).",
          inputSchema: z.object({ id }),
        },
        ({ id }) => run((ctx) => data.projectDetail(ctx, id)),
      );

      server.registerTool(
        "create_project",
        {
          title: "Projekt anlegen",
          description: "Neues Projekt mit Name und passendem Emoji (z. B. 🚀, 🏗️, 🎄).",
          inputSchema: z.object({ name: z.string().min(1).max(80), emoji: z.string().max(16).optional() }),
        },
        ({ name, emoji }) => run((ctx) => data.createProject(ctx, name, emoji)),
      );

      server.registerTool(
        "update_project",
        {
          title: "Projekt ändern",
          description: "Projekt umbenennen, Emoji ändern oder archivieren (archived = true) bzw. reaktivieren.",
          inputSchema: z.object({
            id,
            name: z.string().min(1).max(80).optional(),
            emoji: z.string().max(16).optional(),
            archived: z.boolean().optional(),
          }),
        },
        ({ id, ...changes }) => run((ctx) => data.updateProject(ctx, id, changes)),
      );

      server.registerTool(
        "add_project_item",
        {
          title: "Meilenstein oder Termin anlegen",
          description: "Meilenstein (kind = milestone) oder Termin (kind = event, optional mit Uhrzeit HH:MM) in einem Projekt. Erscheint auch im Kalender der App.",
          inputSchema: z.object({
            project_id: id,
            kind: z.enum(["milestone", "event"]),
            title: z.string().min(1).max(200),
            day: date,
            time: z.string().regex(/^[0-2]\d:[0-5]\d$/, "Uhrzeit HH:MM").optional(),
          }),
        },
        ({ project_id, kind, title, day, time }) => run((ctx) => data.addProjectItem(ctx, project_id, kind, title, day, time ?? null)),
      );

      server.registerTool(
        "update_project_item",
        {
          title: "Meilenstein oder Termin ändern",
          description: "Titel, Datum, Uhrzeit ändern, Meilenstein als erreicht markieren (done) oder Eintrag entfernen (remove = true).",
          inputSchema: z.object({
            id,
            title: z.string().min(1).max(200).optional(),
            day: date.optional(),
            time: z.string().regex(/^[0-2]\d:[0-5]\d$/).nullable().optional(),
            done: z.boolean().optional(),
            remove: z.boolean().optional(),
          }),
        },
        ({ id, ...changes }) => run((ctx) => data.updateProjectItem(ctx, id, changes)),
      );

      server.registerTool(
        "assign_project",
        {
          title: "Projekt zuordnen",
          description: "Ordnet eine Aufgabe (task_id) oder Notiz (note_id) einem Projekt zu, mit milestone_id auch einem Meilenstein (bringt sein Projekt mit). project_id = null löst alles, milestone_id = null nur den Meilenstein.",
          inputSchema: z.object({ task_id: id.optional(), note_id: id.optional(), project_id: id.nullable().optional(), milestone_id: id.nullable().optional() }),
        },
        ({ task_id, note_id, project_id, milestone_id }) =>
          run((ctx) => data.assignProject(ctx, { taskId: task_id, noteId: note_id }, project_id, milestone_id)),
      );

      server.registerTool(
        "undo_last_change",
        {
          title: "Rückgängig",
          description: "Macht den letzten Werkzeug-Aufruf der KI rückgängig, der etwas geändert hat. Mehrfach aufrufen geht weiter zurück.",
          inputSchema: z.object({}),
        },
        () => run(() => data.undoLast(userId)),
      );
    },
    {
      serverInfo: { name: "El Mañana", version: "1.0.0" },
      instructions: INSTRUCTIONS,
    },
  );
}
