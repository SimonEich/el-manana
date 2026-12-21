"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import {
  eventsForDay,
  eventTime,
  getCalendarSettings,
  saveCalendarSettings,
  useCalendarEvents,
  type CalendarEvent,
  type CalendarSource,
} from "@/lib/calendar";
import type { Project, ProjectItem } from "@/lib/db";
import { projectItemsBetween } from "@/lib/repo";
import { ITEM_EMOJI } from "./ProjectsView";

/** Eine Zeile der Tagesagenda: Kalendertermin oder Meilenstein/Termin eines Projekts. */
export interface AgendaRow {
  key: string;
  sort: string;
  time: string;
  icon: string;
  title: string;
  sub?: string;
  done?: boolean;
}

const hhmm = new Intl.DateTimeFormat("de-CH", { hour: "2-digit", minute: "2-digit" });

/** Kalendertermine und Projekt-Einträge eines Tages, nach Zeit sortiert. */
export function agendaRows(
  events: CalendarEvent[] | undefined,
  items: (ProjectItem & { project: Project })[] | undefined,
  day: string,
): AgendaRow[] {
  const rows: AgendaRow[] = [];
  eventsForDay(events, day).forEach((e, i) => {
    const time = eventTime(e, day);
    rows.push({
      key: `cal-${e.start}-${i}`,
      sort: e.allDay || time.startsWith("bis") || time === "ganztägig" ? "00:00" : hhmm.format(new Date(e.start)),
      time,
      icon: "📅",
      title: e.title,
      sub: e.location,
    });
  });
  for (const it of items ?? []) {
    if (it.day !== day) continue;
    rows.push({
      key: `pi-${it.id}`,
      sort: it.time ?? "00:00",
      time: it.kind === "milestone" ? "Meilenstein" : (it.time ?? "ganztägig"),
      icon: `${it.project.emoji}${ITEM_EMOJI[it.kind]}`,
      title: it.title,
      sub: it.project.name,
      done: it.done,
    });
  }
  return rows.sort((a, b) => a.sort.localeCompare(b.sort));
}

/** Termine des Tages (Kalender nur lesend, dazu Meilensteine/Termine aus Projekten) auf der Tagesseite. */
export function DayAgenda({ day }: { day: string }) {
  const { configured, events, errors } = useCalendarEvents(day, day);
  const items = useLiveQuery(() => projectItemsBetween(day, day), [day]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rows = agendaRows(events, items, day);

  if (configured === undefined || items === undefined) return null;

  return (
    <section>
      {configured || rows.length > 0 ? (
        <>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Termine</h2>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Kalender verwalten"
              title="Kalender verwalten"
              className="rounded-md px-1.5 text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            >
              ⚙︎
            </button>
          </div>
          {configured && events === undefined && rows.length === 0 ? (
            <p className="text-sm text-neutral-400">Lade Termine …</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-neutral-400">Keine Termine.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {rows.map((r) => (
                <li key={r.key} className={`flex gap-3 text-sm ${r.done ? "text-neutral-400 line-through" : ""}`}>
                  <span className="w-24 shrink-0 whitespace-nowrap tabular-nums text-neutral-500">{r.time}</span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span aria-hidden className="emoji mr-1.5">
                      {r.icon}
                    </span>
                    {r.title}
                    {r.sub && <span className="text-neutral-400"> · {r.sub}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {errors.map((err) => (
            <p key={err} className="mt-1 text-xs text-orange-700 dark:text-orange-400">
              {err}
            </p>
          ))}
          {!configured && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="mt-1 text-xs text-neutral-500 underline hover:text-neutral-800 dark:hover:text-neutral-200"
            >
              📅 Outlook oder Google dazu einblenden
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="text-xs text-neutral-500 underline hover:text-neutral-800 dark:hover:text-neutral-200"
        >
          📅 Termine aus Outlook oder Google einblenden
        </button>
      )}
      {settingsOpen && <CalendarSettingsDialog onClose={() => setSettingsOpen(false)} />}
    </section>
  );
}

function CalendarSettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useLiveQuery(() => getCalendarSettings(), []);
  const sources = settings?.sources ?? [];
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function add() {
    const clean = url.trim().replace(/^webcals?:\/\//i, "https://");
    if (!/^https:\/\/\S+$/i.test(clean)) {
      setError("Bitte einen https- oder webcal-Link einfügen.");
      return;
    }
    if (/calendar\.google\.com\/calendar\/ical\/[^/]+\/public\//i.test(clean)) {
      setError("Das ist die öffentliche Google-Adresse – sie geht nur bei öffentlichen Kalendern. Nimm die „Privatadresse im iCal-Format“ (enthält „private-“).");
      return;
    }
    if (sources.length >= 5) {
      setError("Höchstens 5 Kalender.");
      return;
    }
    const next: CalendarSource = { name: name.trim() || `Kalender ${sources.length + 1}`, url: clean };
    await saveCalendarSettings({ sources: [...sources, next] });
    setName("");
    setUrl("");
    setError(null);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onPointerDown={onClose}>
      <div
        role="dialog"
        aria-label="Kalender einblenden"
        onPointerDown={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl dark:bg-neutral-900"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Kalender einblenden</h2>
          <button type="button" onClick={onClose} aria-label="Schliessen" className="text-xl leading-none text-neutral-500">
            ×
          </button>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          Termine werden nur angezeigt, El Mañana ändert nichts an deinem Kalender. Du brauchst den geheimen ICS-Link:
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-neutral-600 dark:text-neutral-400">
          <li>
            <b>Outlook / Microsoft 365:</b> outlook.office.com → Einstellungen → Kalender → Freigegebene Kalender → „Kalender veröffentlichen“ →
            Kalender wählen, „Kann alle Details anzeigen“ → ICS-Link kopieren. (Falls die Option fehlt, hat die IT sie gesperrt.)
          </li>
          <li>
            <b>Google:</b> calendar.google.com → Einstellungen (Zahnrad) → links unter „Meine Kalender“ den Kalender wählen → ganz unten „Privatadresse im iCal-Format“ kopieren (nicht die öffentliche Adresse).
          </li>
          <li>
            <b>iCloud:</b> Kalender-App → Kalender freigeben → „Öffentlicher Kalender“ → Link kopieren.
          </li>
        </ul>
        <p className="text-xs text-neutral-500">Behandle den Link wie ein Passwort. Neue Termine erscheinen nach einigen Minuten (je nach Anbieter bis zu einigen Stunden).</p>

        {sources.length > 0 && (
          <ul className="flex flex-col gap-2">
            {sources.map((s, i) => (
              <li key={`${s.url}-${i}`} className="flex items-center gap-2 rounded-lg border border-black/10 px-3 py-2 text-sm dark:border-white/10">
                <span aria-hidden>📅</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{s.name}</span>
                  <span className="block truncate text-xs text-neutral-500">{new URL(s.url).host}/…</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`Kalender „${s.name}“ entfernen?`)) void saveCalendarSettings({ sources: sources.filter((_, j) => j !== i) });
                  }}
                  className="text-xs text-neutral-500 hover:text-red-600"
                >
                  Entfernen
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name, z. B. Arbeit"
            maxLength={40}
            className="rounded-lg border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
          />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://… .ics"
            autoComplete="off"
            spellCheck={false}
            className="rounded-lg border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <button
            type="submit"
            disabled={!url.trim()}
            className="self-start rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
          >
            Kalender hinzufügen
          </button>
        </form>
      </div>
    </div>
  );
}
