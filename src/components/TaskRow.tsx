"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ProjectItem, Task, TaskSize, Topic } from "@/lib/db";
import { addDays, formatDayShort, today } from "@/lib/dates";
import { allProjects, allTopics, deleteTask, ensureTopic, milestonesForProject, moveTask, setTaskDeadline, setTaskLinks, setTaskProject, setTaskSize, setTaskTitle, setTaskTopic, toggleTask } from "@/lib/repo";
import { linksIn } from "@/lib/links";
import { LinkButtons, LinkEditor } from "./Links";
import type { DragProps } from "./SortableList";
import { useDismiss } from "./useDismiss";

const SIZES: TaskSize[] = ["S", "M", "L"];
const CHIP =
  "rounded-md bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600 focus-within:ring-2 focus-within:ring-orange-500/40 hover:ring-2 hover:ring-orange-500/40 dark:bg-neutral-800 dark:text-neutral-300";
const NEW_TOPIC = "__neu__";

export default function TaskRow({
  task,
  day,
  onMessage,
  onOpenDay,
  drag,
}: {
  task: Task;
  /** Tag, auf dem die Aufgabe angezeigt wird; null = Backlog */
  day: string | null;
  onMessage: (msg: string | null) => void;
  /** Gesetzt in der Projektansicht: zeigt Tag und Meilenstein zum Ändern statt des Projekts. */
  onOpenDay?: (day: string) => void;
  /** In einer SortableList: zeigt den Griff zum Verschieben. */
  drag?: DragProps;
}) {
  const inProject = onOpenDay !== undefined;
  // Im Projekt liegt die Zeile schon in einem <li> (mit Hinweis darunter).
  const Row = inProject ? "div" : "li";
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
  const topics = useLiveQuery(() => allTopics(), []);
  const topic = topics?.find((x) => x.id === task.topic_id);
  const [newTopic, setNewTopic] = useState(false);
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
    closeMenu();
    const ok = await moveTask(task.id, target);
    onMessage(ok ? null : `${target ? formatDayShort(target) : "Der Tag"} ist schon voll.`);
  }

  return (
    <Row
      className={`group flex items-center gap-3 rounded-xl border bg-white px-3 py-2.5 dark:bg-neutral-900 ${
        drag?.dragging ? "border-orange-500 shadow-lg" : "border-black/10 shadow-sm dark:border-white/10"
      }`}
    >
      {drag && (
        <button
          type="button"
          {...drag.handle}
          aria-label={`${task.title} verschieben`}
          title="Ziehen zum Verschieben (oder Pfeiltasten)"
          className="-mx-1.5 shrink-0 cursor-grab touch-none select-none px-1 text-lg leading-none text-neutral-400 hover:text-neutral-700 active:cursor-grabbing dark:hover:text-neutral-200"
        >
          ⋮⋮
        </button>
      )}
      <input
        type="checkbox"
        checked={done}
        onChange={() => void toggleTask(task)}
        aria-label={done ? "Als offen markieren" : "Als erledigt markieren"}
        className="h-5 w-5 shrink-0 accent-orange-600"
      />
      {project && !inProject && (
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
        {project && milestone && !inProject && (
          <span title={`Meilenstein in ${project.name}`} className="text-xs text-neutral-500 [overflow-wrap:anywhere]">
            🏁 {milestone.title}
          </span>
        )}
        <LinkButtons links={task.links ?? []} />
        {inProject ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <DayPicker
              value={task.day}
              label="Tag wählen"
              onPick={(d) => void move(d)}
              title={task.day ? "Auf einen anderen Tag legen" : "Auf einen Tag legen"}
              className={CHIP}
            >
              {task.day ? `📅 ${formatDayShort(task.day)}` : "📥 Backlog"}
            </DayPicker>
            {milestones && milestones.length > 0 && (
              <MilestoneSelect task={task} milestones={milestones} current={milestone} />
            )}
            <TopicSelect task={task} topics={topics ?? []} current={topic} onNew={() => setNewTopic(true)} className={CHIP}>
              🏷️ {topic?.name ?? "Thema"}
            </TopicSelect>
            {task.deadline && <DeadlineChip taskId={task.id} deadline={task.deadline} done={done} />}
          </div>
        ) : (
          (topic || task.deadline) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {topic && (
                <TopicSelect task={task} topics={topics ?? []} current={topic} onNew={() => setNewTopic(true)} className={CHIP}>
                  🏷️ {topic.name}
                </TopicSelect>
              )}
              {task.deadline && <DeadlineChip taskId={task.id} deadline={task.deadline} done={done} />}
            </div>
          )
        )}
        {newTopic && <NewTopicInput taskId={task.id} onClose={() => setNewTopic(false)} />}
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
            <TopicSelect
              task={task}
              topics={topics ?? []}
              current={topic}
              onNew={() => setNewTopic(true)}
              onPicked={closeMenu}
              className="block w-full px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              🏷️ {topic ? "Thema ändern" : "Thema …"}
            </TopicSelect>
            <MenuItem onClick={() => setLinkMenu(true)}>🔗 {task.links?.length ? "Links bearbeiten" : "Link …"}</MenuItem>
            <DayPicker
              label="Deadline wählen"
              value={task.deadline ?? null}
              onPick={(d) => {
                closeMenu();
                void setTaskDeadline(task.id, d);
              }}
              className="block w-full px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              ⏰ {task.deadline ? "Deadline ändern" : "Deadline …"}
            </DayPicker>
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
            <DayPicker
              value={task.day}
              label="Tag wählen"
              onPick={(d) => void move(d)}
              className="block w-full px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              📅 Auf Tag …
            </DayPicker>
            {inProject && task.day && <MenuItem onClick={() => onOpenDay(task.day!)}>Tag öffnen →</MenuItem>}
            {(inProject ? task.day !== today() : !day) && <MenuItem onClick={() => move(today())}>Auf heute</MenuItem>}
            {/* In der Tagesansicht zählt der angezeigte Tag, im Projekt der heutige. */}
            {inProject
              ? task.day !== addDays(today(), 1) && <MenuItem onClick={() => move(addDays(today(), 1))}>Auf morgen</MenuItem>
              : day && <MenuItem onClick={() => move(addDays(day, 1))}>Auf morgen</MenuItem>}
            {(inProject ? task.day : day) && <MenuItem onClick={() => move(null)}>Ins Backlog</MenuItem>}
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
    </Row>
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
function DayPicker({
  value,
  label,
  onPick,
  className,
  title,
  children,
}: {
  value: string | null;
  label: string;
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
        aria-label={label}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}

/** Meilenstein einer Aufgabe wählen (Projektansicht). */
function MilestoneSelect({ task, milestones, current }: { task: Task; milestones: ProjectItem[]; current?: ProjectItem }) {
  return (
    <label
      title={current ? "Meilenstein ändern" : "An einen Meilenstein hängen"}
      className={`relative cursor-pointer ${CHIP}`}
    >
      🏁 {current ? "ändern" : "zuordnen"}
      <select
        value={current?.id ?? ""}
        onChange={(e) => void setTaskProject(task.id, task.project_id ?? null, e.target.value || null)}
        aria-label={`Meilenstein für ${task.title}`}
        className="absolute inset-0 w-full cursor-pointer opacity-0"
      >
        <option value="">Ohne Meilenstein</option>
        {milestones.map((m) => (
          <option key={m.id} value={m.id}>
            {m.title} ({formatDayShort(m.day)})
          </option>
        ))}
      </select>
    </label>
  );
}

/** Thema einer Aufgabe wählen; „Neues Thema“ öffnet ein Eingabefeld in der Zeile. */
function TopicSelect({
  task,
  topics,
  current,
  onNew,
  onPicked,
  className,
  children,
}: {
  task: Task;
  topics: Topic[];
  current?: Topic;
  onNew: () => void;
  onPicked?: () => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <label title={current ? "Thema ändern" : "Thema zuordnen"} className={`relative cursor-pointer [overflow-wrap:anywhere] ${className}`}>
      {children}
      <select
        value={current?.id ?? ""}
        onChange={(e) => {
          if (e.target.value === NEW_TOPIC) onNew();
          else void setTaskTopic(task.id, e.target.value || null);
          onPicked?.();
        }}
        aria-label={`Thema für ${task.title}`}
        className="absolute inset-0 w-full cursor-pointer opacity-0"
      >
        <option value="">Ohne Thema</option>
        {topics.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
        <option value={NEW_TOPIC}>+ Neues Thema …</option>
      </select>
    </label>
  );
}

function NewTopicInput({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const [name, setName] = useState("");
  const cancelled = useRef(false);
  return (
    <input
      autoFocus
      value={name}
      maxLength={100}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") cancelled.current = true;
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
      onBlur={async () => {
        if (!cancelled.current && name.trim()) await setTaskTopic(taskId, await ensureTopic(name));
        onClose();
      }}
      placeholder="Neues Thema"
      aria-label="Neues Thema"
      className="w-44 max-w-full rounded-md border border-orange-400/60 bg-transparent px-2 py-0.5 text-xs outline-none"
    />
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
    <DayPicker
      label="Deadline wählen"
      value={deadline}
      onPick={(d) => void setTaskDeadline(taskId, d)}
      title={`Deadline: ${formatDayShort(deadline)} (${hint}) – klicken zum Ändern`}
      className={`rounded-md px-1.5 py-0.5 text-xs font-medium hover:ring-2 hover:ring-orange-500/40 ${tone}`}
    >
      <span className="emoji">⏰</span> {formatDayShort(deadline)}
      {!done && <span className="opacity-75"> · {hint}</span>}
    </DayPicker>
  );
}
