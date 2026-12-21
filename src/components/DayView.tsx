"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { addDays, formatDayLong, isoWeek, isWeekend, today } from "@/lib/dates";
import { addNote, addTask, MAX_TASKS_PER_DAY, notesForDay, tasksForDay } from "@/lib/repo";
import NoteCard from "./NoteCard";
import TaskRow from "./TaskRow";
import CountryDialog, { LocationChip } from "./CountryDialog";
import { DayCloseBanner } from "./DayClose";
import { DayAgenda } from "./Calendar";
import { MeditationButton } from "./MeditationPage";
import { TrainingButton } from "./TrainingPage";
import Weather from "./Weather";

export default function DayView({
  day,
  onDayChange,
  onOpenTraining,
  onOpenMeditation,
}: {
  day: string;
  onDayChange: (day: string) => void;
  onOpenTraining: () => void;
  onOpenMeditation: () => void;
}) {
  const tasks = useLiveQuery(() => tasksForDay(day), [day]);
  const notes = useLiveQuery(() => notesForDay(day), [day]);
  const [message, setMessage] = useState<string | null>(null);
  const [countryOpen, setCountryOpen] = useState(false);

  const weekend = isWeekend(day);
  const isToday = day === today();
  const free = MAX_TASKS_PER_DAY - (tasks?.length ?? 0);

  return (
    <div className="flex flex-col gap-8">
      {/* Datum */}
      <section className="flex items-center gap-2">
        <NavButton label="Vorheriger Tag" onClick={() => onDayChange(addDays(day, -1))}>
          ‹
        </NavButton>
        <div className="flex-1 text-center">
          <label className="relative inline-block cursor-pointer">
            <span className="text-lg font-semibold">{formatDayLong(day)}</span>
            <input
              type="date"
              // Unsichtbares Feld: Klick mit der Maus öffnet sonst nicht überall den Kalender.
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker();
                } catch {
                  // ältere Browser: Fokus genügt
                }
              }}
              value={day}
              onChange={(e) => e.target.value && onDayChange(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
              aria-label="Datum wählen"
            />
          </label>
          <div className="mt-1 flex items-center justify-center gap-2 text-xs text-neutral-500">
            <span>KW {isoWeek(day)}</span>
            <LocationChip day={day} onOpen={() => setCountryOpen(true)} />
            {weekend && (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 font-medium text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">
                Wochenende
              </span>
            )}
            {!isToday && (
              <button type="button" onClick={() => onDayChange(today())} className="underline hover:text-neutral-800 dark:hover:text-neutral-200">
                Heute
              </button>
            )}
          </div>
        </div>
        <NavButton label="Nächster Tag" onClick={() => onDayChange(addDays(day, 1))}>
          ›
        </NavButton>
      </section>

      {/* Wetter für diesen Tag (soweit Vorhersage vorhanden) */}
      <Weather day={day} />

      {/* Tagesabschluss / Offenes von früheren Tagen */}
      <div className="-mt-4 flex flex-col gap-2 empty:hidden">
        <DayCloseBanner day={day} onGoTo={onDayChange} />
      </div>

      {/* Termine aus verbundenen Kalendern (nur lesend) */}
      <DayAgenda day={day} />

      {/* 3 Main Tasks */}
      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">3 Main Tasks</h2>
          <div className="flex gap-2">
            <TrainingButton day={day} onOpen={onOpenTraining} />
            <MeditationButton day={day} onOpen={onOpenMeditation} />
          </div>
        </div>
        <ul className="flex flex-col gap-2">
          {tasks?.map((task) => (
            <TaskRow key={task.id} task={task} day={day} onMessage={setMessage} />
          ))}
          {tasks &&
            Array.from({ length: free }, (_, i) => (
              <EmptySlot key={`empty-${tasks.length + i}`} day={day} label={`Aufgabe ${tasks.length + 1 + i}`} onMessage={setMessage} />
            ))}
        </ul>
        {free === 0 && <p className="mt-2 text-xs text-neutral-500">Alle 3 Slots belegt. Weitere Aufgaben kommen ins Backlog.</p>}
        {message && <p className="mt-2 text-sm text-orange-700 dark:text-orange-400">{message}</p>}
      </section>

      {/* Notizen */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Notizen</h2>
          <button
            type="button"
            onClick={() => void addNote(day)}
            className="rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700"
          >
            + Notiz
          </button>
        </div>
        <div className="flex flex-col gap-3">
          {notes?.map((note) => (
            <NoteCard key={note.id} note={note} />
          ))}
          {notes?.length === 0 && <p className="text-sm text-neutral-400">Noch keine Notizen für diesen Tag.</p>}
        </div>
      </section>
      {countryOpen && <CountryDialog from={day} to={day} onClose={() => setCountryOpen(false)} />}
    </div>
  );
}

function NavButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex h-10 w-10 items-center justify-center rounded-full text-2xl text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
    >
      {children}
    </button>
  );
}

/** Freier Slot: speichert bei Enter oder beim Verlassen des Feldes. */
function EmptySlot({ day, label, onMessage }: { day: string; label: string; onMessage: (msg: string | null) => void }) {
  const [title, setTitle] = useState("");

  async function save() {
    if (!title.trim()) return;
    const where = await addTask(title, day);
    setTitle("");
    onMessage(where === "backlog" ? "Der Tag ist voll – die Aufgabe liegt im Backlog." : null);
  }

  return (
    <li>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          }
        }}
        placeholder={label}
        aria-label={`Neue Aufgabe (${label})`}
        className="w-full rounded-xl border border-dashed border-black/20 bg-transparent px-4 py-3 placeholder:text-neutral-400 focus:border-solid focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/20"
      />
    </li>
  );
}
