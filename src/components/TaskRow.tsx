"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Task, TaskSize } from "@/lib/db";
import { addDays, formatDayShort, today } from "@/lib/dates";
import { allProjects, deleteTask, milestonesForProject, moveTask, setTaskDeadline, setTaskLinks, setTaskProject, setTaskSize, setTaskTitle, toggleTask } from "@/lib/repo";
import { linksIn } from "@/lib/links";
import { LinkButtons, LinkEditor } from "./Links";
import { useDismiss } from "./useDismiss";

const SIZES: TaskSize[] = ["S", "M", "L"];

export default function TaskRow({
  task,
  day,
  onMessage,
}: {
  task: Task;
  /** Tag, auf dem die Aufgabe angezeigt wird; null = Backlog */
  day: string | null;
  onMessage: (msg: string | null) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [prevTitle, setPrevTitle] = useState(task.title);
  const [menuOpen, setMenuOpen] = useState(false);
  const [projectMenu, setProjectMenu] = useState(false);
  const [linkMenu, setLinkMenu] = useState(false);
  const projects = useLiveQuery(() => allProjects(), []);
  const project = projects?.find((p) => p.id === task.project_id);
  const milestones = useLiveQuery(
    async () => (task.project_id ? milestonesForProject(task.project_id) : []),
    [task.project_id],
  );
  const milestone = milestones?.find((m) => m.id === task.milestone_id);
  const menuRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  // Titelfeld wächst mit, damit lange Titel ganz sichtbar sind (mehrzeilig).
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [title]);
  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    setProjectMenu(false);
    setLinkMenu(false);
  }, []);
  useDismiss(menuRef, menuOpen, closeMenu);
  // Adresse im gespeicherten Titel (ältere Aufgaben): abtrennen und als Link anhängen.
  useEffect(() => {
    if (linksIn(task.title).length > 0) void setTaskTitle(task, task.title);
  }, [task]);
  const done = task.status === "done";

  // Änderungen von anderen Geräten übernehmen.
  if (task.title !== prevTitle) {
    setPrevTitle(task.title);
    setTitle(task.title);
  }

  function saveTitle() {
    if (!title.trim()) setTitle(task.title);
    else if (title.trim() !== task.title) void setTaskTitle(task, title).then(setTitle);
  }

  async function move(target: string | null) {
    setMenuOpen(false);
    const ok = await moveTask(task.id, target);
    onMessage(ok ? null : `${target ? formatDayShort(target) : "Der Tag"} ist schon voll.`);
  }

  return (
    <li className="group flex items-center gap-3 rounded-xl border border-black/10 bg-white px-3 py-2.5 shadow-sm dark:border-white/10 dark:bg-neutral-900">
      <input
        type="checkbox"
        checked={done}
        onChange={() => void toggleTask(task)}
        aria-label={done ? "Als offen markieren" : "Als erledigt markieren"}
        className="h-5 w-5 shrink-0 accent-orange-600"
      />
      {project && (
        <span title={`Projekt: ${project.name}`} aria-label={`Projekt: ${project.name}`} className="emoji shrink-0 text-lg leading-none">
          {project.emoji}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <textarea
          ref={titleRef}
          rows={1}
          value={title}
          onChange={(e) => setTitle(e.target.value.replace(/\s*\n\s*/g, " "))}
          onBlur={saveTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          aria-label="Titel"
          className={`w-full min-w-0 resize-none overflow-hidden bg-transparent leading-snug focus:outline-none ${done ? "text-neutral-400 line-through" : ""}`}
        />
        {project && milestone && (
          <span title={`Meilenstein in ${project.name}`} className="text-xs text-neutral-500 [overflow-wrap:anywhere]">
            🏁 {milestone.title}
          </span>
        )}
        <LinkButtons links={task.links ?? []} />
        {task.deadline && <DeadlineChip taskId={task.id} deadline={task.deadline} done={done} />}
      </div>

      <div className="flex shrink-0 gap-0.5" role="group" aria-label="Größe">
        {SIZES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void setTaskSize(task.id, task.size === s ? null : s)}
            title={task.size === s && task.size_source === "ai" ? "Von der KI geschätzt" : `Größe ${s}`}
            className={`h-6 w-6 rounded-md text-xs font-semibold ${
              task.size === s
                ? "bg-orange-600 text-white"
                : "text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div ref={menuRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}
          aria-label="Aktionen"
          aria-expanded={menuOpen}
          className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          ⋯
        </button>
        {menuOpen && projectMenu && (
          <div className="absolute right-0 z-10 mt-1 max-h-72 w-56 overflow-y-auto rounded-xl border border-black/10 bg-white text-sm shadow-lg dark:border-white/10 dark:bg-neutral-900">
            <MenuItem onClick={() => setProjectMenu(false)}>‹ Zurück</MenuItem>
            {(projects ?? []).map((p) => (
              <div key={p.id}>
                <MenuItem
                  onClick={async () => {
                    await setTaskProject(task.id, p.id);
                    // Menü offen lassen, wenn man noch einen Meilenstein wählen kann.
                    if (p.id === task.project_id || (await milestonesForProject(p.id)).length === 0) closeMenu();
                  }}
                >
                  <span className="emoji mr-2">{p.emoji}</span>
                  {p.name}
                  {p.id === task.project_id && !milestone && " ✓"}
                </MenuItem>
                {p.id === task.project_id &&
                  milestones?.map((m) => (
                    <MenuItem
                      key={m.id}
                      onClick={() => {
                        closeMenu();
                        void setTaskProject(task.id, p.id, m.id);
                      }}
                    >
                      <span className="block pl-6 text-xs">
                        🏁 {m.title}
                        {m.id === milestone?.id && " ✓"}
                      </span>
                    </MenuItem>
                  ))}
              </div>
            ))}
            {(projects ?? []).length === 0 && <p className="px-3 py-2 text-xs text-neutral-500">Noch keine Projekte – lege eines im Reiter 📁 Projekte an.</p>}
            {task.project_id && (
              <MenuItem
                onClick={() => {
                  closeMenu();
                  void setTaskProject(task.id, null);
                }}
              >
                Kein Projekt
              </MenuItem>
            )}
          </div>
        )}
        {menuOpen && linkMenu && (
          <div className="absolute right-0 z-10 mt-1 w-72 rounded-xl border border-black/10 bg-white shadow-lg dark:border-white/10 dark:bg-neutral-900">
            <LinkEditor links={task.links ?? []} onChange={(links) => void setTaskLinks(task.id, links)} />
          </div>
        )}
        {menuOpen && !projectMenu && !linkMenu && (
          <div className="absolute right-0 z-10 mt-1 w-44 overflow-hidden rounded-xl border border-black/10 bg-white text-sm shadow-lg dark:border-white/10 dark:bg-neutral-900">
            <MenuItem onClick={() => setProjectMenu(true)}>📁 Projekt …</MenuItem>
            <MenuItem onClick={() => setLinkMenu(true)}>🔗 {task.links?.length ? "Links bearbeiten" : "Link …"}</MenuItem>
            <DeadlinePicker
              value={task.deadline ?? null}
              onPick={(d) => {
                closeMenu();
                void setTaskDeadline(task.id, d);
              }}
              className="block w-full px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              ⏰ {task.deadline ? "Deadline ändern" : "Deadline …"}
            </DeadlinePicker>
            {task.deadline && (
              <MenuItem
                onClick={() => {
                  closeMenu();
                  void setTaskDeadline(task.id, null);
                }}
              >
                Deadline entfernen
              </MenuItem>
            )}
            {day && <MenuItem onClick={() => move(addDays(day, 1))}>Auf morgen</MenuItem>}
            {day ? (
              <MenuItem onClick={() => move(null)}>Ins Backlog</MenuItem>
            ) : (
              <MenuItem onClick={() => move(today())}>Auf heute</MenuItem>
            )}
            <MenuItem
              danger
              onClick={() => {
                setMenuOpen(false);
                void deleteTask(task.id);
              }}
            >
              Löschen
            </MenuItem>
          </div>
        )}
      </div>
    </li>
  );
}

function MenuItem({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block w-full px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 ${
        danger ? "text-red-600 dark:text-red-400" : ""
      }`}
    >
      {children}
    </button>
  );
}

/** Tage bis zur Deadline (negativ = überfällig). */
function daysUntil(deadline: string): number {
  return Math.round((Date.parse(`${deadline}T12:00:00`) - Date.parse(`${today()}T12:00:00`)) / 86_400_000);
}

/** Datumsfeld, das sich per Klick auf den ganzen Bereich öffnet. */
function DeadlinePicker({
  value,
  onPick,
  className,
  title,
  children,
}: {
  value: string | null;
  onPick: (day: string) => void;
  className: string;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <label title={title} className={`relative cursor-pointer ${className}`}>
      {children}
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
        value={value ?? ""}
        onChange={(e) => {
          if (e.target.value && e.target.value !== value) onPick(e.target.value);
        }}
        aria-label="Deadline wählen"
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}

function DeadlineChip({ taskId, deadline, done }: { taskId: string; deadline: string; done: boolean }) {
  const left = daysUntil(deadline);
  const hint = left < 0 ? `${-left} ${left === -1 ? "Tag" : "Tage"} überfällig` : left === 0 ? "heute fällig" : left === 1 ? "morgen fällig" : `in ${left} Tagen`;
  const tone = done
    ? "bg-neutral-100 text-neutral-400 dark:bg-neutral-800"
    : left < 0
      ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
      : left <= 2
        ? "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300"
        : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300";
  return (
    <DeadlinePicker
      value={deadline}
      onPick={(d) => void setTaskDeadline(taskId, d)}
      title={`Deadline: ${formatDayShort(deadline)} (${hint}) – klicken zum Ändern`}
      className={`rounded-md px-1.5 py-0.5 text-xs font-medium hover:ring-2 hover:ring-orange-500/40 ${tone}`}
    >
      <span className="emoji">⏰</span> {formatDayShort(deadline)}
      {!done && <span className="opacity-75"> · {hint}</span>}
    </DeadlinePicker>
  );
}
