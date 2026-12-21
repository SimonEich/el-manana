"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Task, TaskSize } from "@/lib/db";
import { addDays, formatDayShort, today } from "@/lib/dates";
import { allProjects, deleteTask, moveTask, setTaskProject, setTaskSize, toggleTask, updateTask } from "@/lib/repo";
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
  const projects = useLiveQuery(() => allProjects(), []);
  const project = projects?.find((p) => p.id === task.project_id);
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
  }, []);
  useDismiss(menuRef, menuOpen, closeMenu);
  const done = task.status === "done";

  // Änderungen von anderen Geräten übernehmen.
  if (task.title !== prevTitle) {
    setPrevTitle(task.title);
    setTitle(task.title);
  }

  function saveTitle() {
    const clean = title.trim();
    if (!clean) setTitle(task.title);
    else if (clean !== task.title) void updateTask(task.id, { title: clean });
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
        className={`min-w-0 flex-1 resize-none overflow-hidden bg-transparent leading-snug focus:outline-none ${done ? "text-neutral-400 line-through" : ""}`}
      />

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
          onClick={() => setMenuOpen((o) => !o)}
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
              <MenuItem
                key={p.id}
                onClick={() => {
                  closeMenu();
                  void setTaskProject(task.id, p.id);
                }}
              >
                <span className="emoji mr-2">{p.emoji}</span>
                {p.name}
                {p.id === task.project_id && " ✓"}
              </MenuItem>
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
        {menuOpen && !projectMenu && (
          <div className="absolute right-0 z-10 mt-1 w-44 overflow-hidden rounded-xl border border-black/10 bg-white text-sm shadow-lg dark:border-white/10 dark:bg-neutral-900">
            <MenuItem onClick={() => setProjectMenu(true)}>📁 Projekt …</MenuItem>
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
