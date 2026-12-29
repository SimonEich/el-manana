"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import type { Project, ProjectItem, ProjectItemKind, Task } from "@/lib/db";
import { formatDayShort, today } from "@/lib/dates";
import {
  addNote,
  addProject,
  addProjectItem,
  addTask,
  allProjects,
  getProject,
  itemsForProject,
  notesForProject,
  removeProjectItem,
  setTaskProject,
  tasksForProject,
  toggleTask,
  updateProject,
  updateProjectItem,
} from "@/lib/repo";
import { linksIn, mergeLinks } from "@/lib/links";
import EmojiPicker from "./EmojiPicker";
import { LinkButtons } from "./Links";

export const ITEM_EMOJI: Record<ProjectItemKind, string> = { milestone: "🏁", event: "📅" };

/** Reiter „Projekte“: Liste aller Projekte, Klick öffnet die Detailansicht. */
export default function ProjectsView({ onOpenDay }: { onOpenDay: (day: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (openId) return <ProjectDetail id={openId} onBack={() => setOpenId(null)} onOpenDay={onOpenDay} />;
  return <ProjectList onOpen={setOpenId} />;
}

function ProjectList({ onOpen }: { onOpen: (id: string) => void }) {
  const [showArchived, setShowArchived] = useState(false);
  const projects = useLiveQuery(() => allProjects(true), []);
  const summary = useLiveQuery(async () => {
    const out = new Map<string, { open: number; done: number; next?: { emoji: string; title: string; day: string } }>();
    const t = today();
    for (const p of await allProjects(true)) {
      const tasks = await tasksForProject(p.id);
      const items = (await itemsForProject(p.id)).filter((i) => i.day >= t && !i.done);
      out.set(p.id, {
        open: tasks.filter((x) => x.status === "open").length,
        done: tasks.filter((x) => x.status === "done").length,
        next: items[0] ? { emoji: ITEM_EMOJI[items[0].kind], title: items[0].title, day: items[0].day } : undefined,
      });
    }
    return out;
  }, []);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("📁");

  if (!projects) return null;
  const active = projects.filter((p) => !p.archived_at);
  const archived = projects.filter((p) => p.archived_at);
  const list = showArchived ? archived : active;

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const id = await addProject(name, emoji);
          setName("");
          setEmoji("📁");
          onOpen(id);
        }}
      >
        <EmojiPicker value={emoji} onChange={setEmoji} size="text-2xl" label="Emoji für das neue Projekt" />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Neues Projekt, z. B. Website-Relaunch"
          maxLength={80}
          className="min-w-0 flex-1 rounded-xl border border-black/15 bg-white px-4 py-2.5 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/15 dark:bg-neutral-900"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="rounded-xl bg-orange-600 px-3 py-2.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
        >
          + Projekt
        </button>
      </form>

      {list.length === 0 && (
        <p className="text-sm text-neutral-400">
          {showArchived ? "Keine archivierten Projekte." : "Noch keine Projekte. Lege oben eines an."}
        </p>
      )}

      <ul className="grid gap-3 sm:grid-cols-2">
        {list.map((p) => {
          const s = summary?.get(p.id);
          const total = (s?.open ?? 0) + (s?.done ?? 0);
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onOpen(p.id)}
                className="flex w-full items-start gap-3 rounded-xl border border-black/10 bg-white p-4 text-left transition-colors hover:border-orange-400/60 dark:border-white/10 dark:bg-neutral-900"
              >
                <span className="emoji text-3xl leading-none" aria-hidden>
                  {p.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                  <span className="mt-1 block text-xs text-neutral-500">
                    ✓ {s?.done ?? 0} / {total} Aufgaben
                  </span>
                  {total > 0 && (
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                      <span className="block h-full rounded-full bg-orange-500" style={{ width: `${((s?.done ?? 0) / total) * 100}%` }} />
                    </span>
                  )}
                  {s?.next && (
                    <span className="mt-1.5 block truncate text-xs text-neutral-600 dark:text-neutral-300">
                      {s.next.emoji} {s.next.title} · {formatDayShort(s.next.day)}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {(archived.length > 0 || showArchived) && (
        <button type="button" onClick={() => setShowArchived((v) => !v)} className="self-start text-sm text-neutral-500 underline">
          {showArchived ? "← Aktive Projekte" : `🗄️ Archivierte Projekte (${archived.length})`}
        </button>
      )}
    </div>
  );
}

function ProjectDetail({ id, onBack, onOpenDay }: { id: string; onBack: () => void; onOpenDay: (day: string) => void }) {
  const project = useLiveQuery(() => getProject(id), [id]);
  const items = useLiveQuery(() => itemsForProject(id), [id]);
  const tasks = useLiveQuery(() => tasksForProject(id), [id]);
  const notes = useLiveQuery(() => notesForProject(id), [id]);
  const [editingName, setEditingName] = useState(false);

  if (project === undefined) return null;
  if (project === null) {
    return (
      <button type="button" onClick={onBack} className="text-sm underline">
        ← Projekte
      </button>
    );
  }

  const t = today();
  const openTasks = (tasks ?? []).filter((x) => x.status === "open");
  const doneTasks = (tasks ?? []).filter((x) => x.status === "done");
  const milestones = (items ?? []).filter((i) => i.kind === "milestone");
  const milestoneIds = new Set(milestones.map((m) => m.id));
  const looseTasks = [...openTasks, ...doneTasks].filter((x) => !x.milestone_id || !milestoneIds.has(x.milestone_id));

  return (
    <div className="flex flex-col gap-6">
      <button type="button" onClick={onBack} className="self-start text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200">
        ‹ Projekte
      </button>

      <header className="flex items-center gap-3">
        <EmojiPicker value={project.emoji} onChange={(e) => void updateProject(id, { emoji: e })} size="text-4xl" label="Projekt-Emoji ändern" />
        {editingName ? (
          <input
            autoFocus
            defaultValue={project.name}
            maxLength={80}
            onBlur={(e) => {
              setEditingName(false);
              if (e.target.value.trim()) void updateProject(id, { name: e.target.value.trim() });
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="min-w-0 flex-1 rounded-lg border border-orange-400/60 bg-transparent px-2 py-1 text-xl font-semibold outline-none"
          />
        ) : (
          <h2 className="min-w-0 flex-1 text-xl font-semibold [overflow-wrap:anywhere]">
            <button type="button" onClick={() => setEditingName(true)} title="Umbenennen" className="text-left hover:underline">
              {project.name}
            </button>
          </h2>
        )}
      </header>

      {/* Meilensteine & Termine */}
      <section>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">🏁 Meilensteine & 📅 Termine</h3>
        {items && items.length === 0 && <p className="mb-2 text-sm text-neutral-400">Noch nichts geplant.</p>}
        <ol className="relative mb-3 flex flex-col gap-1 border-l-2 border-orange-500/30 pl-4">
          {items?.map((i) => (
            <li key={i.id}>
              <div className={`relative flex items-center gap-2 text-sm ${i.done || i.day < t ? "text-neutral-400" : ""}`}>
              <span aria-hidden className="absolute -left-[25px] flex h-4 w-4 items-center justify-center rounded-full bg-white text-xs dark:bg-neutral-950">
                {ITEM_EMOJI[i.kind]}
              </span>
              {i.kind === "milestone" && (
                <input
                  type="checkbox"
                  checked={i.done}
                  onChange={(e) => void updateProjectItem(i.id, { done: e.target.checked })}
                  aria-label={`${i.title} erreicht`}
                  className="h-4 w-4 accent-green-600"
                />
              )}
              <button type="button" onClick={() => onOpenDay(i.day)} className="w-20 shrink-0 text-left tabular-nums hover:underline">
                {formatDayShort(i.day)}
              </button>
              {i.time && <span className="tabular-nums text-neutral-500">{i.time}</span>}
              <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${i.done ? "line-through" : ""}`}>{i.title}</span>
              <button
                type="button"
                onClick={() => void removeProjectItem(i.id)}
                aria-label={`${i.title} entfernen`}
                className="px-1 text-neutral-400 hover:text-red-600"
              >
                ×
              </button>
              </div>
              {i.kind === "milestone" && (
                <MilestoneTasks
                  milestone={i}
                  tasks={(tasks ?? []).filter((x) => x.milestone_id === i.id)}
                  milestones={milestones}
                  onOpenDay={onOpenDay}
                />
              )}
            </li>
          ))}
        </ol>
        <AddItem projectId={id} />
      </section>

      {/* Aufgaben */}
      <section>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          ✅ Aufgaben <span className="font-normal normal-case text-neutral-400">{doneTasks.length} / {(tasks ?? []).length} erledigt</span>
        </h3>
        <ul className="flex flex-col gap-1">
          {looseTasks.map((task) => (
            <ProjectTask key={task.id} task={task} milestones={milestones} onOpenDay={onOpenDay} />
          ))}
        </ul>
        {looseTasks.length < (tasks ?? []).length && (
          <p className="mt-1 text-xs text-neutral-500">
            {(tasks ?? []).length - looseTasks.length} weitere oben bei den Meilensteinen.
          </p>
        )}
        <QuickAdd placeholder="Aufgabe hinzufügen (landet im Backlog)" onAdd={(title) => addTask(title, null, id)} />
        <p className="mt-1 text-xs text-neutral-500">Tipp: Aufgaben auf der Tagesseite über ⋯ → Projekt zuordnen, auch direkt einem Meilenstein.</p>
      </section>

      {/* Notizen */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">📝 Notizen</h3>
          <button
            type="button"
            onClick={async () => {
              await addNote(t, null, id);
              onOpenDay(t);
            }}
            className="text-sm text-orange-700 hover:underline dark:text-orange-400"
          >
            + Notiz heute
          </button>
        </div>
        {notes && notes.length === 0 && <p className="text-sm text-neutral-400">Noch keine Notizen zugeordnet.</p>}
        <ul className="flex flex-col gap-2">
          {notes?.map((n) => (
            <li key={n.id} className="rounded-xl border border-black/10 p-3 text-sm dark:border-white/10">
              <button type="button" onClick={() => onOpenDay(n.day)} className="mb-1 text-xs font-medium text-orange-700 hover:underline dark:text-orange-400">
                {formatDayShort(n.day)} →
              </button>
              <p className="mb-1 line-clamp-4 whitespace-pre-wrap">{n.content || (n.links?.length ? "" : "(leer)")}</p>
              <LinkButtons links={mergeLinks(n.links, linksIn(n.content))} />
            </li>
          ))}
        </ul>
      </section>

      <ArchiveButton project={project} onDone={onBack} />
    </div>
  );
}

/** Aufgabe im Projekt, mit Auswahl des Meilensteins. */
function ProjectTask({ task, milestones, onOpenDay }: { task: Task; milestones: ProjectItem[]; onOpenDay: (day: string) => void }) {
  const current = milestones.find((m) => m.id === task.milestone_id);
  return (
    <li className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={task.status === "done"} onChange={() => void toggleTask(task)} aria-label={task.title} className="h-4 w-4 accent-orange-600" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span className={`[overflow-wrap:anywhere] ${task.status === "done" ? "text-neutral-400 line-through" : ""}`}>{task.title}</span>
        <LinkButtons links={mergeLinks(task.links, linksIn(task.title))} />
      </div>
      {milestones.length > 0 && (
        <label
          title={current ? "Meilenstein ändern" : "An einen Meilenstein hängen"}
          className="relative shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-xs text-neutral-500 focus-within:ring-2 focus-within:ring-orange-500/40 hover:bg-neutral-100 dark:hover:bg-neutral-800"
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
      )}
      {task.day ? (
        <button type="button" onClick={() => onOpenDay(task.day!)} className="shrink-0 text-xs text-orange-700 hover:underline dark:text-orange-400">
          {formatDayShort(task.day)}
        </button>
      ) : (
        <span className="shrink-0 text-xs text-neutral-400">📥 Backlog</span>
      )}
    </li>
  );
}

/** Aufgaben eines Meilensteins mit Fortschritt und Schnelleingabe. */
function MilestoneTasks({
  milestone,
  tasks,
  milestones,
  onOpenDay,
}: {
  milestone: ProjectItem;
  tasks: Task[];
  milestones: ProjectItem[];
  onOpenDay: (day: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const done = tasks.filter((x) => x.status === "done").length;
  return (
    <div className="mb-2 ml-6 mt-1 flex flex-col gap-1">
      {tasks.length > 0 && (
        <ul className="flex flex-col gap-1">
          {tasks.map((task) => (
            <ProjectTask key={task.id} task={task} milestones={milestones} onOpenDay={onOpenDay} />
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3 text-xs text-neutral-500">
        {tasks.length > 0 && (
          <span>
            ✓ {done} / {tasks.length}
          </span>
        )}
        <button type="button" onClick={() => setAdding((v) => !v)} aria-expanded={adding} className="hover:text-orange-600">
          {adding ? "Fertig" : "+ Aufgabe"}
        </button>
      </div>
      {adding && (
        <QuickAdd
          autoFocus
          placeholder={`Aufgabe für „${milestone.title}“ (landet im Backlog)`}
          onAdd={(title) => addTask(title, null, milestone.project_id, milestone.id)}
        />
      )}
    </div>
  );
}

function AddItem({ projectId }: { projectId: string }) {
  const [kind, setKind] = useState<ProjectItemKind>("milestone");
  const [title, setTitle] = useState("");
  const [day, setDay] = useState(today);
  const [time, setTime] = useState("");

  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-black/15 p-2 dark:border-white/15"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || !day) return;
        await addProjectItem(projectId, kind, title, day, time || null);
        setTitle("");
        setTime("");
      }}
    >
      <div className="flex rounded-lg border border-neutral-300 p-0.5 text-sm dark:border-neutral-700" role="radiogroup" aria-label="Art">
        {(["milestone", "event"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-md px-2 py-0.5 ${kind === k ? "bg-orange-600 text-white" : "text-neutral-600 dark:text-neutral-300"}`}
          >
            {ITEM_EMOJI[k]} {k === "milestone" ? "Meilenstein" : "Termin"}
          </button>
        ))}
      </div>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={kind === "milestone" ? "z. B. Go-Live" : "z. B. Kickoff"}
        maxLength={200}
        className="min-w-0 flex-1 basis-40 rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
      />
      <input
        type="date"
        value={day}
        onChange={(e) => setDay(e.target.value)}
        aria-label="Datum"
        className="rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-sm dark:border-neutral-700"
      />
      {kind === "event" && (
        <input
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          aria-label="Uhrzeit (optional)"
          className="rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-sm dark:border-neutral-700"
        />
      )}
      <button
        type="submit"
        disabled={!title.trim()}
        className="rounded-lg bg-orange-600 px-3 py-1 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
      >
        Hinzufügen
      </button>
    </form>
  );
}

function QuickAdd({ placeholder, autoFocus, onAdd }: { placeholder: string; autoFocus?: boolean; onAdd: (title: string) => Promise<unknown> }) {
  const [title, setTitle] = useState("");
  return (
    <form
      className="mt-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        await onAdd(title);
        setTitle("");
      }}
    >
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="w-full rounded-xl border border-dashed border-black/20 bg-transparent px-3 py-2 text-sm placeholder:text-neutral-400 focus:border-solid focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/20"
      />
    </form>
  );
}

function ArchiveButton({ project, onDone }: { project: Project; onDone: () => void }) {
  return project.archived_at ? (
    <button
      type="button"
      onClick={() => void updateProject(project.id, { archived_at: null })}
      className="self-start text-sm text-orange-700 underline dark:text-orange-400"
    >
      Projekt wieder aktivieren
    </button>
  ) : (
    <button
      type="button"
      onClick={async () => {
        if (!confirm(`Projekt „${project.name}“ archivieren? Aufgaben und Notizen bleiben erhalten.`)) return;
        await updateProject(project.id, { archived_at: new Date().toISOString() });
        onDone();
      }}
      className="self-start text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
    >
      🗄️ Projekt archivieren
    </button>
  );
}
