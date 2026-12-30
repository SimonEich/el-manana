"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useRef, useState } from "react";
import { db, type Note, type NoteImage } from "@/lib/db";
import { formatDayShort } from "@/lib/dates";
import { allNotes, allTopics, archiveNote, archivedNotes, deleteTopic, renameTopic, restoreNote } from "@/lib/repo";
import NoteCard, { ImageThumb } from "./NoteCard";
import { linkLabel, linksIn, mergeLinks } from "@/lib/links";
import { LinkButtons } from "./Links";
import { useDismiss } from "./useDismiss";

const NO_TOPIC = "__ohne__";

/** Text und Links einer Notiz für die Suche. */
const searchText = (n: Note) => [n.content, ...(n.links ?? []).flatMap((l) => [linkLabel(l), l.url])].join("\n").toLowerCase();

/** Alle Notizen nach Themen gruppiert, mit Volltextsuche. Bearbeitet wird am jeweiligen Tag. */
export default function NotesView({ onOpenDay }: { onOpenDay: (day: string) => void }) {
  const notes = useLiveQuery(() => allNotes(), []);
  const topics = useLiveQuery(() => allTopics(), []);
  const images = useLiveQuery(async () => (await db.note_images.toArray()).filter((i) => !i.deleted_at), []);
  const [query, setQuery] = useState("");
  const [topicFilter, setTopicFilter] = useState<string | null>(null);
  const archived = useLiveQuery(() => archivedNotes(), []);
  const [showArchive, setShowArchive] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  if (!notes || !topics) return null;

  const topicName = new Map(topics.map((t) => [t.id, t.name]));
  const imagesByNote = new Map<string, NoteImage[]>();
  for (const img of images ?? []) {
    imagesByNote.set(img.note_id, [...(imagesByNote.get(img.note_id) ?? []), img]);
  }

  const q = query.trim().toLowerCase();
  const visible = notes.filter((n) => {
    if (n.id === editingId) return true;
    if (n.content.trim() === "" && !imagesByNote.has(n.id) && !n.links?.length) return false;
    const key = n.topic_id && topicName.has(n.topic_id) ? n.topic_id : NO_TOPIC;
    if (topicFilter && key !== topicFilter) return false;
    if (!q) return true;
    return searchText(n).includes(q) || (topicName.get(n.topic_id ?? "") ?? "").toLowerCase().includes(q);
  });

  // Gruppieren nach Thema; innerhalb eines Themas neueste zuerst.
  const groups = new Map<string, Note[]>();
  for (const n of visible) {
    const key = n.topic_id && topicName.has(n.topic_id) ? n.topic_id : NO_TOPIC;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const ordered = [...groups.entries()]
    .map(([key, list]) => ({
      key,
      name: key === NO_TOPIC ? "Ohne Thema" : (topicName.get(key) ?? ""),
      notes: list.sort((a, b) => b.day.localeCompare(a.day) || b.position - a.position),
    }))
    .sort((a, b) => (a.key === NO_TOPIC ? 1 : b.key === NO_TOPIC ? -1 : a.name.localeCompare(b.name, "de")));

  const usedTopics = topics.filter((t) => notes.some((n) => n.topic_id === t.id));

  const archiveToggle = (showArchive || (archived?.length ?? 0) > 0) && (
    <button
      type="button"
      onClick={() => setShowArchive((v) => !v)}
      className="self-start text-sm text-neutral-500 underline hover:text-neutral-800 dark:hover:text-neutral-200"
    >
      {showArchive ? "← Zurück zu den Notizen" : `🗄️ Archiv (${archived?.length ?? 0})`}
    </button>
  );

  if (showArchive) {
    const list = (archived ?? []).filter(
      (n) => !q || searchText(n).includes(q) || (topicName.get(n.topic_id ?? "") ?? "").toLowerCase().includes(q),
    );
    return (
      <div className="flex flex-col gap-6">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Archiv durchsuchen …"
          aria-label="Archiv durchsuchen"
          className="w-full rounded-xl border border-black/15 bg-white px-4 py-2.5 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/15 dark:bg-neutral-900"
        />
        {archiveToggle}
        <p className="-mt-3 text-xs text-neutral-500">Archivierte Notizen bleiben gespeichert und lassen sich jederzeit wiederherstellen.</p>
        {list.length === 0 && <p className="text-sm text-neutral-400">Keine archivierten Notizen gefunden.</p>}
        <div className="flex flex-col gap-3">
          {list.map((n) => (
            <article
              key={n.id}
              className="rounded-xl border border-dashed border-black/15 bg-white/60 p-3 dark:border-white/15 dark:bg-neutral-900/60"
            >
              <div className="mb-1 flex items-center gap-2 text-xs">
                <span className="font-medium text-neutral-500">{formatDayShort(n.day)}</span>
                {n.topic_id && topicName.has(n.topic_id) && (
                  <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                    {topicName.get(n.topic_id)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void restoreNote(n.id)}
                  className="ml-auto rounded-md px-2 py-1 font-medium text-orange-700 hover:bg-orange-500/10 dark:text-orange-400"
                >
                  Wiederherstellen
                </button>
              </div>
              {n.content.trim() && (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  <Highlight text={n.content} query={q} />
                </p>
              )}
              <div className="mt-2 empty:hidden">
                <LinkButtons links={mergeLinks(n.links, linksIn(n.content))} />
              </div>
              {imagesByNote.has(n.id) && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {imagesByNote.get(n.id)!.map((img) => (
                    <ImageThumb key={img.id} image={img} />
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Notizen durchsuchen …"
        aria-label="Notizen durchsuchen"
        className="w-full rounded-xl border border-black/15 bg-white px-4 py-2.5 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:border-white/15 dark:bg-neutral-900"
      />

      {archiveToggle}

      {usedTopics.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Nach Thema filtern">
          <Chip active={topicFilter === null} onClick={() => setTopicFilter(null)}>Alle</Chip>
          {usedTopics.map((t) => (
            <Chip key={t.id} active={topicFilter === t.id} onClick={() => setTopicFilter(topicFilter === t.id ? null : t.id)}>
              {t.name}
            </Chip>
          ))}
        </div>
      )}

      {ordered.length === 0 && (
        <p className="text-sm text-neutral-400">
          {q || topicFilter ? "Keine Notizen gefunden." : "Noch keine Notizen. Lege sie in der Tagesansicht mit „+ Notiz“ an."}
        </p>
      )}

      {ordered.map((group) => (
        <section key={group.key}>
          {group.key === NO_TOPIC ? (
            <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">
              {group.name}
              <span className="font-normal normal-case text-neutral-400">{group.notes.length}</span>
            </h2>
          ) : (
            <TopicHeading
              id={group.key}
              name={group.name}
              count={notes.filter((n) => n.topic_id === group.key).length}
              shown={group.notes.length}
              onGone={() => setTopicFilter((f) => (f === group.key ? null : f))}
            />
          )}
          <div className="flex flex-col gap-3">
            {group.notes.map((n) =>
              n.id === editingId ? (
                <NoteCard key={n.id} note={n} autoFocus onDone={() => setEditingId(null)} />
              ) : (
                <article
                  key={n.id}
                  className="rounded-xl border border-black/10 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-neutral-900"
                >
                  <div className="mb-1 flex items-center">
                    <button
                      type="button"
                      onClick={() => onOpenDay(n.day)}
                      className="text-xs font-medium text-orange-700 hover:underline dark:text-orange-400"
                    >
                      {formatDayShort(n.day)} →
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(n.id)}
                      className="ml-auto rounded-md px-2 py-0.5 text-xs text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                    >
                      ✏️ Bearbeiten
                    </button>
                    <button
                      type="button"
                      onClick={() => void archiveNote(n.id)}
                      className="rounded-md px-2 py-0.5 text-xs text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                    >
                      Archivieren
                    </button>
                  </div>
                  {n.content.trim() && (
                    <p
                      onDoubleClick={() => setEditingId(n.id)}
                      title="Doppelklick zum Bearbeiten"
                      className="whitespace-pre-wrap text-sm leading-relaxed"
                    >
                      <Highlight text={n.content} query={q} />
                    </p>
                  )}
                  <div className="mt-2 empty:hidden">
                    <LinkButtons links={mergeLinks(n.links, linksIn(n.content))} />
                  </div>
                  {imagesByNote.has(n.id) && (
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {imagesByNote.get(n.id)!.map((img) => (
                        <ImageThumb key={img.id} image={img} />
                      ))}
                    </div>
                  )}
                </article>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Themen-Überschrift mit Menü zum Umbenennen und Löschen. */
function TopicHeading({
  id,
  name,
  count,
  shown,
  onGone,
}: {
  id: string;
  name: string;
  /** alle Notizen des Themas */
  count: number;
  /** davon gerade sichtbar (Suche) */
  shown: number;
  onGone: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuRef, menuOpen, closeMenu);

  async function save() {
    setEditing(false);
    const result = await renameTopic(id, draft);
    if (result === "merged") onGone();
  }

  async function remove() {
    setMenuOpen(false);
    const what =
      count === 1
        ? "Die Notiz bleibt erhalten und landet unter „Ohne Thema“."
        : `Die ${count} Notizen bleiben erhalten und landen unter „Ohne Thema“.`;
    if (!confirm(`Thema „${name}“ löschen?\n${what}\nAufgaben mit diesem Thema bleiben ebenfalls, nur ohne Thema.`)) return;
    await deleteTopic(id);
    onGone();
  }

  if (editing) {
    return (
      <input
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(name);
            setEditing(false);
          }
        }}
        aria-label="Neuer Name für das Thema"
        className="mb-3 w-full max-w-xs rounded-lg border border-orange-400/60 bg-white px-2 py-1 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-orange-500/40 dark:bg-neutral-900"
      />
    );
  }

  return (
    <div className="mb-3 flex items-center gap-2">
      <h2 className="flex items-baseline gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">
        {name}
        <span className="font-normal normal-case text-neutral-400">{shown}</span>
      </h2>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label={`Thema „${name}“ bearbeiten`}
          aria-expanded={menuOpen}
          className="flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800"
        >
          ⋯
        </button>
        {menuOpen && (
          <div className="absolute left-0 z-10 mt-1 w-40 overflow-hidden rounded-xl border border-black/10 bg-white text-sm shadow-lg dark:border-white/10 dark:bg-neutral-900">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setDraft(name);
                setEditing(true);
              }}
              className="block w-full px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Umbenennen
            </button>
            <button
              type="button"
              onClick={() => void remove()}
              className="block w-full px-3 py-2 text-left text-red-600 hover:bg-neutral-100 dark:text-red-400 dark:hover:bg-neutral-800"
            >
              Löschen
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        active
          ? "bg-orange-600 text-white"
          : "bg-neutral-200/70 text-neutral-700 hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
      }`}
    >
      {children}
    </button>
  );
}

/** Suchbegriff im Text hervorheben. */
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  const lower = text.toLowerCase();
  let i = 0;
  for (let hit = lower.indexOf(query); hit !== -1; hit = lower.indexOf(query, i)) {
    parts.push(text.slice(i, hit));
    parts.push(
      <mark key={hit} className="rounded bg-orange-200 px-0.5 text-inherit dark:bg-orange-800/60">
        {text.slice(hit, hit + query.length)}
      </mark>,
    );
    i = hit + query.length;
  }
  parts.push(text.slice(i));
  return <>{parts}</>;
}
