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
  allTopics,
  getProject,
  itemsForProject,
  moveInProject,
  notesForProject,
  removeProjectItem,
  tasksForProject,
  updateProject,
  updateProjectItem,
} from "@/lib/repo";
import EmojiPicker from "./EmojiPicker";
import NoteCard from "./NoteCard";
import SortableList, { type DragProps } from "./SortableList";
import TaskRow from "./TaskRow";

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
  /** null = alles, "none" = ohne Meilenstein, sonst die ID des Meilensteins */
  const [filter, setFilter] = useState<string | null>(null);
  /** Thema: null = alle, "none" = ohne Thema, sonst die ID */
  const [topicFilter, setTopicFilter] = useState<string | null>(null);
  const topics = useLiveQuery(() => allTopics(), []);
  const [editItemId, setEditItemId] = useState<string | null>(null);
  const [newNoteId, setNewNoteId] = useState<string | null>(null);

  if (project === undefined) return null;
  if (project === null) {
    return (
      <button type="button" onClick={onBack} className="text-sm underline">
        ← Projekte
      </button>
    );
  }

  const t = today();
  const milestones = (items ?? []).filter((i) => i.kind === "milestone");
  const milestoneIds = new Set(milestones.map((m) => m.id));
  // Gelöschte Meilensteine zählen wie keiner, auch als Filter.
  const milestoneOf = (x: { milestone_id?: string | null }) => (x.milestone_id && milestoneIds.has(x.milestone_id) ? x.milestone_id : "none");
  const active = filter && (milestoneIds.has(filter) || (filter === "none" && milestones.length > 0)) ? filter : null;
  const activeMilestone = milestones.find((m) => m.id === active);
  // Nur Themen, die in diesem Projekt vorkommen; gelöschte Themen zählen wie keines.
  const usedTopics = (topics ?? []).filter((x) => notes?.some((n) => n.topic_id === x.id) || tasks?.some((k) => k.topic_id === x.id));
  const topicOf = (n: { topic_id?: string | null }) => (usedTopics.some((x) => x.id === n.topic_id) ? n.topic_id! : "none");
  const activeTopic = topicFilter && (topicFilter === "none" ? usedTopics.length > 0 : usedTopics.some((x) => x.id === topicFilter)) ? topicFilter : null;
  const filtered = Boolean(active || activeTopic);
  const newTopicId = activeTopic === "none" ? null : activeTopic;
  const inFilter = (x: { milestone_id?: string | null; topic_id?: string | null }) =>
    (!active || milestoneOf(x) === active) && (!activeTopic || topicOf(x) === activeTopic);
  const countedTasks = (tasks ?? []).filter(inFilter);
  // Ohne Filter stehen Aufgaben mit Meilenstein oben beim Meilenstein.
  const listedTasks = filtered ? countedTasks : countedTasks.filter((x) => milestoneOf(x) === "none");
  const shownNotes = (notes ?? []).filter(inFilter);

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
              {editItemId === i.id ? (
                <EditItem item={i} onClose={() => setEditItemId(null)} />
              ) : (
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
              <button
                type="button"
                onClick={() => setEditItemId(i.id)}
                title="Bearbeiten"
                className={`min-w-0 flex-1 text-left [overflow-wrap:anywhere] hover:underline ${i.done ? "line-through" : ""}`}
              >
                {i.title}
              </button>
              <button
                type="button"
                onClick={() => setEditItemId(i.id)}
                aria-label={`${i.title} bearbeiten`}
                title="Name, Datum … bearbeiten"
                className="rounded-md px-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                ✏️
              </button>
              <button
                type="button"
                onClick={() => void removeProjectItem(i.id)}
                aria-label={`${i.title} entfernen`}
                className="px-1 text-neutral-400 hover:text-red-600"
              >
                ×
              </button>
              </div>
              )}
              {i.kind === "milestone" && !filtered && (
                <MilestoneTasks
                  milestone={i}
                  tasks={(tasks ?? []).filter((x) => x.milestone_id === i.id)}
                  onOpenDay={onOpenDay}
                />
              )}
            </li>
          ))}
        </ol>
        <AddItem projectId={id} />
      </section>

      {(milestones.length > 0 || usedTopics.length > 0) && (
        <div className="flex flex-col gap-3">
          {milestones.length > 0 && (
            <FilterChips
              title="Meilenstein"
              active={active}
              onChange={setFilter}
              options={[...milestones.map((m) => ({ key: m.id, label: `🏁 ${m.title}` })), { key: "none", label: "Ohne Meilenstein" }]}
            />
          )}
          {usedTopics.length > 0 && (
            <FilterChips
              title="Thema"
              active={activeTopic}
              onChange={setTopicFilter}
              options={[...usedTopics.map((x) => ({ key: x.id, label: `🏷️ ${x.name}` })), { key: "none", label: "Ohne Thema" }]}
            />
          )}
        </div>
      )}

      {/* Aufgaben */}
      <section>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          ✅ Aufgaben <span className="font-normal normal-case text-neutral-400">{countedTasks.filter((x) => x.status === "done").length} / {countedTasks.length} erledigt</span>
        </h3>
        {filtered && tasks && listedTasks.length === 0 && <p className="mb-2 text-sm text-neutral-400">Keine Aufgaben für diesen Filter.</p>}
        <ProjectTasks projectId={id} tasks={listedTasks} onOpenDay={onOpenDay} />
        {listedTasks.length < countedTasks.length && (
          <p className="mt-1 text-xs text-neutral-500">
            {countedTasks.length - listedTasks.length} weitere oben bei den Meilensteinen.
          </p>
        )}
        <QuickAdd
          placeholder={activeMilestone ? `Aufgabe für „${activeMilestone.title}“ (landet im Backlog)` : "Aufgabe hinzufügen (landet im Backlog)"}
          onAdd={(title) => addTask(title, null, id, activeMilestone?.id, newTopicId)}
        />
      </section>

      {/* Notizen */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">📝 Notizen</h3>
          <button
            type="button"
            onClick={async () => setNewNoteId(await addNote(t, newTopicId, id, activeMilestone?.id))}
            className="text-sm text-orange-700 hover:underline dark:text-orange-400"
          >
            + Notiz
          </button>
        </div>
        {notes && shownNotes.length === 0 && (
          <p className="text-sm text-neutral-400">{filtered ? "Keine Notizen für diesen Filter." : "Noch keine Notizen zugeordnet."}</p>
        )}
        <SortableList
          items={shownNotes}
          className="flex flex-col gap-3"
          onMove={(from, to) => void moveInProject("notes", id, shownNotes.map((n) => n.id), from, to)}
          renderRow={(n, _, drag) => (
            <li key={n.id} style={drag.style}>
              <NoteCard note={n} autoFocus={n.id === newNoteId} onOpenDay={onOpenDay} drag={shownNotes.length > 1 ? drag : undefined} />
            </li>
          )}
        />
      </section>

      <ArchiveButton project={project} onDone={onBack} />
    </div>
  );
}

/** Filterzeile; ein zweiter Klick auf den aktiven Filter hebt ihn auf. */
function FilterChips({
  title,
  active,
  onChange,
  options,
}: {
  title: string;
  active: string | null;
  onChange: (key: string | null) => void;
  options: { key: string; label: string }[];
}) {
  return (
    <div role="group" aria-label={`Nach ${title} filtern`}>
      <div className="mb-1 text-xs text-neutral-500">{title}</div>
      <div className="flex flex-wrap gap-1.5">
        {[{ key: null, label: "Alle" }, ...options].map(({ key, label }) => (
          <button
            key={key ?? "all"}
            type="button"
            aria-pressed={active === key}
            onClick={() => onChange(active === key ? null : key)}
            className={`max-w-full truncate rounded-full border px-3 py-1 text-xs ${
              active === key
                ? "border-orange-600 bg-orange-600 text-white"
                : "border-neutral-300 text-neutral-600 hover:border-orange-500 dark:border-neutral-700 dark:text-neutral-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Aufgabenliste im Projekt, am Griff verschiebbar. */
function ProjectTasks({ projectId, tasks, onOpenDay }: { projectId: string; tasks: Task[]; onOpenDay: (day: string) => void }) {
  return (
    <SortableList
      items={tasks}
      onMove={(from, to) => void moveInProject("tasks", projectId, tasks.map((t) => t.id), from, to)}
      renderRow={(task, _, drag) => (
        <ProjectTask key={task.id} task={task} onOpenDay={onOpenDay} drag={drag} sortable={tasks.length > 1} />
      )}
    />
  );
}

/** Aufgabe im Projekt: dieselbe Zeile wie in der Tagesansicht, Hinweise direkt darunter. */
function ProjectTask({ task, onOpenDay, drag, sortable }: { task: Task; onOpenDay: (day: string) => void; drag: DragProps; sortable: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <li style={drag.style}>
      <TaskRow task={task} day={task.day} onMessage={setMessage} onOpenDay={onOpenDay} drag={sortable ? drag : undefined} />
      {message && (
        <p role="status" className="mt-1 px-3 text-sm text-orange-700 dark:text-orange-400">
          {message}
        </p>
      )}
    </li>
  );
}

/** Aufgaben eines Meilensteins mit Fortschritt und Schnelleingabe. */
function MilestoneTasks({
  milestone,
  tasks,
  onOpenDay,
}: {
  milestone: ProjectItem;
  tasks: Task[];
  onOpenDay: (day: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const done = tasks.filter((x) => x.status === "done").length;
  return (
    <div className="mb-2 mt-1 flex flex-col gap-1.5 sm:ml-6">
      {tasks.length > 0 && <ProjectTasks projectId={milestone.project_id} tasks={tasks} onOpenDay={onOpenDay} />}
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

/** Meilenstein oder Termin bearbeiten: Name, Datum, bei Terminen auch die Uhrzeit. */
function EditItem({ item, onClose }: { item: ProjectItem; onClose: () => void }) {
  const [title, setTitle] = useState(item.title);
  const [day, setDay] = useState(item.day);
  const [time, setTime] = useState(item.time ?? "");
  const field = "rounded-lg border border-neutral-300 bg-transparent px-2 py-1 text-sm outline-none focus:border-orange-500 dark:border-neutral-700";
  return (
    <form
      className="my-1 flex flex-wrap items-center gap-2 rounded-xl border border-orange-400/60 p-2"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || !day) return;
        await updateProjectItem(item.id, { title: title.trim(), day, ...(item.kind === "event" ? { time: time || null } : {}) });
        onClose();
      }}
    >
      <span aria-hidden>{ITEM_EMOJI[item.kind]}</span>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Name" maxLength={200} className={`min-w-0 flex-1 basis-48 ${field}`} />
      <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Datum" className={field} />
      {item.kind === "event" && (
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Uhrzeit (optional)" className={field} />
      )}
      <button
        type="submit"
        disabled={!title.trim() || !day}
        className="rounded-lg bg-orange-600 px-3 py-1 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
      >
        Speichern
      </button>
      <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">
        Abbrechen
      </button>
    </form>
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
