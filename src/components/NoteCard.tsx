"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useRef, useState } from "react";
import { db, type Note, type NoteImage } from "@/lib/db";
import { addImage, allProjects, allTopics, archiveNote, deleteImage, deleteNote, ensureTopic, milestonesForProject, moveNote, setNoteLinks, setNoteProject, updateNote } from "@/lib/repo";
import { formatDayShort } from "@/lib/dates";
import { linksIn, mergeLinks, normalizeUrl } from "@/lib/links";
import { loadImageBlob } from "@/lib/sync";
import { LinkButtons, LinkEditor } from "./Links";
import type { DragProps } from "./SortableList";
import { useDismiss } from "./useDismiss";

const SAVE_DELAY_MS = 500;

export default function NoteCard({
  note,
  autoFocus = false,
  onDone,
  onOpenDay,
  drag,
}: {
  note: Note;
  /** Textfeld gleich fokussieren (Bearbeiten aus der Notizansicht). */
  autoFocus?: boolean;
  /** Zeigt „Fertig“ (Notizansicht). */
  onDone?: () => void;
  /** Projektansicht: „Tag öffnen“, und lange Notizen bleiben bis zum Anklicken kompakt. */
  onOpenDay?: (day: string) => void;
  /** In einer SortableList: zeigt den Griff zum Verschieben. */
  drag?: DragProps;
}) {
  const topics = useLiveQuery(() => allTopics(), []);
  const images = useLiveQuery(
    async () => (await db.note_images.where("note_id").equals(note.id).toArray()).filter((i) => !i.deleted_at),
    [note.id],
  );

  const topicName = topics?.find((t) => t.id === note.topic_id)?.name ?? "";
  const [topic, setTopic] = useState(topicName);
  const [prevTopicName, setPrevTopicName] = useState(topicName);
  const [content, setContent] = useState(note.content);
  const [prevContent, setPrevContent] = useState(note.content);
  const [editing, setEditing] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const linksRef = useRef<HTMLDivElement>(null);
  const closeLinks = useCallback(() => setLinksOpen(false), []);
  useDismiss(linksRef, linksOpen, closeLinks);
  const isEmpty = content.trim() === "" && !images?.length && !note.links?.length;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // Beim Bearbeiten aus der Notizansicht: Cursor ans Textende.
  useEffect(() => {
    const el = textRef.current;
    if (!autoFocus || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  // Änderungen von anderen Geräten übernehmen – aber nicht, während hier getippt wird.
  if (topicName !== prevTopicName) {
    setPrevTopicName(topicName);
    setTopic(topicName);
  }
  if (note.content !== prevContent) {
    setPrevContent(note.content);
    if (!editing) setContent(note.content);
  }

  // Ausstehende Änderung beim Verlassen speichern.
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  function changeContent(value: string) {
    setContent(value);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void updateNote(note.id, { content: value }), SAVE_DELAY_MS);
  }

  function flushContent() {
    setEditing(false);
    clearTimeout(saveTimer.current);
    if (content !== note.content) void updateNote(note.id, { content });
  }

  async function saveTopic() {
    const id = await ensureTopic(topic);
    if (id !== note.topic_id) await updateNote(note.id, { topic_id: id });
  }

  function onPaste(e: React.ClipboardEvent) {
    const files = Array.from(e.clipboardData.items)
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);
    if (files.length === 0) {
      // Nur eine Adresse eingefügt: als Link-Button anhängen statt als langer Text
      const text = e.clipboardData.getData("text/plain").trim();
      const url = /^https?:\/\//i.test(text) ? normalizeUrl(text) : null;
      if (!url) return;
      e.preventDefault();
      void setNoteLinks(note.id, mergeLinks(note.links, [{ url }]));
      return;
    }
    e.preventDefault();
    files.forEach((f) => void addImage(note.id, f));
  }

  const listId = `topics-${note.id}`;

  return (
    <article
      className={`rounded-xl border bg-white p-3 dark:bg-neutral-900 ${
        drag?.dragging ? "border-orange-500 shadow-lg" : "border-black/10 shadow-sm dark:border-white/10"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {drag && (
          <button
            type="button"
            {...drag.handle}
            aria-label="Notiz verschieben"
            title="Ziehen zum Verschieben (oder Pfeiltasten)"
            className="-ml-1 cursor-grab touch-none select-none px-1 text-lg leading-none text-neutral-400 hover:text-neutral-700 active:cursor-grabbing dark:hover:text-neutral-200"
          >
            ⋮⋮
          </button>
        )}
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onBlur={() => void saveTopic()}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          list={listId}
          placeholder="Thema"
          aria-label="Thema"
          className="min-w-0 flex-1 basis-32 rounded-md bg-neutral-100 px-2 py-1 text-xs font-medium text-neutral-700 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:bg-neutral-800 dark:text-neutral-200"
        />
        <datalist id={listId}>
          {topics?.map((t) => (
            <option key={t.id} value={t.name} />
          ))}
        </datalist>
        <ProjectSelect noteId={note.id} projectId={note.project_id ?? null} />
        {note.project_id && <MilestoneSelect noteId={note.id} projectId={note.project_id} milestoneId={note.milestone_id ?? null} />}
        <MoveDay noteId={note.id} day={note.day} onMoved={() => flushContent()} />
        <button
          type="button"
          onClick={() => {
            // Leere Notizen verschwinden ganz, alles andere kommt ins Archiv (Notizen → Archiv).
            if (isEmpty) void deleteNote(note.id);
            else void archiveNote(note.id);
          }}
          title="Ins Archiv (wiederherstellbar unter Notizen → Archiv)"
          aria-label="Notiz archivieren"
          className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
        >
          {isEmpty ? "Entfernen" : "Archivieren"}
        </button>
        {onDone && (
          <button
            type="button"
            onClick={() => {
              flushContent();
              onDone();
            }}
            className="rounded-md bg-orange-600 px-2 py-1 text-xs font-medium text-white hover:bg-orange-700"
          >
            Fertig
          </button>
        )}
      </div>

      <textarea
        value={content}
        onChange={(e) => changeContent(e.target.value)}
        onFocus={() => setEditing(true)}
        onBlur={flushContent}
        onPaste={onPaste}
        ref={textRef}
        placeholder="Notiz … (Bilder mit Cmd+V einfügen)"
        rows={3}
        className={`block min-h-20 w-full resize-none bg-transparent leading-relaxed [field-sizing:content] placeholder:text-neutral-400 focus:outline-none ${onOpenDay ? "max-h-48 focus:max-h-none" : ""}`}
      />

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <LinkButtons links={mergeLinks(note.links, linksIn(content))} />
        <div ref={linksRef} className="relative">
          <button
            type="button"
            onClick={() => setLinksOpen((o) => !o)}
            aria-expanded={linksOpen}
            className="rounded-lg px-2 py-1 text-xs text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          >
            {note.links?.length ? "✏️ Links" : "🔗 Link"}
          </button>
          {linksOpen && (
            <div className="absolute left-0 z-20 mt-1 w-72 rounded-xl border border-black/10 bg-white shadow-lg dark:border-white/10 dark:bg-neutral-900">
              <LinkEditor links={note.links ?? []} onChange={(links) => void setNoteLinks(note.id, links)} />
            </div>
          )}
        </div>
        {onOpenDay && (
          <button
            type="button"
            onClick={() => onOpenDay(note.day)}
            className="ml-auto rounded-lg px-2 py-1 text-xs text-orange-700 hover:underline dark:text-orange-400"
          >
            Tag öffnen →
          </button>
        )}
      </div>

      {images && images.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {images.map((img) => (
            <ImageThumb key={img.id} image={img} />
          ))}
        </div>
      )}
    </article>
  );
}

export function ImageThumb({ image }: { image: NoteImage }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    loadImageBlob(image.id, image.storage_path).then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image.id, image.storage_path]);

  return (
    <div className="group relative aspect-video overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- lokales Blob-Bild, next/image passt hier nicht */}
          <img src={url} alt="Eingefügtes Bild" className="h-full w-full object-cover" />
        </a>
      ) : (
        <div className="flex h-full items-center justify-center text-xs text-neutral-400">Bild offline nicht verfügbar</div>
      )}
      <button
        type="button"
        onClick={() => void deleteImage(image.id)}
        aria-label="Bild entfernen"
        className="absolute right-1 top-1 hidden h-6 w-6 items-center justify-center rounded-full bg-black/60 text-xs text-white group-hover:flex"
      >
        ✕
      </button>
    </div>
  );
}

/** Notiz auf einen anderen Tag verschieben (Datum wählen). */
function MoveDay({ noteId, day, onMoved }: { noteId: string; day: string; onMoved: () => void }) {
  return (
    <label
      title="Auf einen anderen Tag verschieben"
      className="relative shrink-0 cursor-pointer rounded-md bg-neutral-100 px-1.5 py-1 text-xs text-neutral-700 hover:ring-2 hover:ring-orange-500/40 dark:bg-neutral-800 dark:text-neutral-200"
    >
      📅 {formatDayShort(day)}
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
        onChange={(e) => {
          if (!e.target.value || e.target.value === day) return;
          onMoved();
          void moveNote(noteId, e.target.value);
        }}
        aria-label="Notiz auf anderen Tag verschieben"
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}

/** Projekt einer Notiz wählen (kompakt, mit Emoji). */
function ProjectSelect({ noteId, projectId }: { noteId: string; projectId: string | null }) {
  const projects = useLiveQuery(() => allProjects(), []);
  if (!projects || (projects.length === 0 && !projectId)) return null;
  return (
    <select
      value={projectId ?? ""}
      onChange={(e) => void setNoteProject(noteId, e.target.value || null)}
      aria-label="Projekt"
      className="max-w-36 rounded-md bg-neutral-100 px-1.5 py-1 text-xs text-neutral-700 focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:bg-neutral-800 dark:text-neutral-200"
    >
      <option value="">📁 Projekt …</option>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.emoji} {p.name}
        </option>
      ))}
    </select>
  );
}

/** Meilenstein im Projekt der Notiz wählen; ohne Meilensteine im Projekt nichts anzeigen. */
function MilestoneSelect({ noteId, projectId, milestoneId }: { noteId: string; projectId: string; milestoneId: string | null }) {
  const milestones = useLiveQuery(() => milestonesForProject(projectId), [projectId]);
  if (!milestones?.length) return null;
  return (
    <select
      value={milestones.some((m) => m.id === milestoneId) ? milestoneId! : ""}
      onChange={(e) => void setNoteProject(noteId, projectId, e.target.value || null)}
      aria-label="Meilenstein"
      className="max-w-36 rounded-md bg-neutral-100 px-1.5 py-1 text-xs text-neutral-700 focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:bg-neutral-800 dark:text-neutral-200"
    >
      <option value="">🏁 Meilenstein …</option>
      {milestones.map((m) => (
        <option key={m.id} value={m.id}>
          🏁 {m.title}
        </option>
      ))}
    </select>
  );
}
