"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import {
  eventsForDay,
  eventTime,
  getCalendarSettings,
  saveCalendarSettings,
  useCalendarEvents,
  type CalendarSource,
} from "@/lib/calendar";

/** Termine des Tages (nur lesend) auf der Tagesseite. */
export function DayAgenda({ day }: { day: string }) {
  const { configured, events, errors } = useCalendarEvents(day, day);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const list = eventsForDay(events, day);

  if (configured === undefined) return null;

  return (
    <section>
      {configured ? (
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
          {events === undefined ? (
            <p className="text-sm text-neutral-400">Lade Termine …</p>
          ) : list.length === 0 ? (
            <p className="text-sm text-neutral-400">Keine Termine.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {list.map((e, i) => (
                <li key={`${e.start}-${e.title}-${i}`} className="flex gap-3 text-sm">
                  <span className="w-24 shrink-0 whitespace-nowrap tabular-nums text-neutral-500">{eventTime(e, day)}</span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {e.title}
                    {e.location && <span className="text-neutral-400"> · {e.location}</span>}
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
            <b>Google:</b> calendar.google.com → Einstellungen → Kalender wählen → „Privatadresse im iCal-Format“.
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
