"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { db, type Note, type NoteImage } from "@/lib/db";
import { formatDayShort } from "@/lib/dates";
import { allNotes, allTopics } from "@/lib/repo";
import { ImageThumb } from "./NoteCard";

const NO_TOPIC = "__ohne__";

/** Alle Notizen nach Themen gruppiert, mit Volltextsuche. Bearbeitet wird am jeweiligen Tag. */
export default function NotesView({ onOpenDay }: { onOpenDay: (day: string) => void }) {
  const notes = useLiveQuery(() => allNotes(), []);
  const topics = useLiveQuery(() => allTopics(), []);
  const images = useLiveQuery(async () => (await db.note_images.toArray()).filter((i) => !i.deleted_at), []);
  const [query, setQuery] = useState("");
  const [topicFilter, setTopicFilter] = useState<string | null>(null);

  if (!notes || !topics) return null;

  const topicName = new Map(topics.map((t) => [t.id, t.name]));
  const imagesByNote = new Map<string, NoteImage[]>();
  for (const img of images ?? []) {
    imagesByNote.set(img.note_id, [...(imagesByNote.get(img.note_id) ?? []), img]);
  }

  const q = query.trim().toLowerCase();
  const visible = notes.filter((n) => {
    if (n.content.trim() === "" && !imagesByNote.has(n.id)) return false;
    const key = n.topic_id && topicName.has(n.topic_id) ? n.topic_id : NO_TOPIC;
    if (topicFilter && key !== topicFilter) return false;
    if (!q) return true;
    return n.content.toLowerCase().includes(q) || (topicName.get(n.topic_id ?? "") ?? "").toLowerCase().includes(q);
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
          <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">
            {group.name}
            <span className="font-normal normal-case text-neutral-400">{group.notes.length}</span>
          </h2>
          <div className="flex flex-col gap-3">
            {group.notes.map((n) => (
              <article
                key={n.id}
                className="rounded-xl border border-black/10 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-neutral-900"
              >
                <button
                  type="button"
                  onClick={() => onOpenDay(n.day)}
                  className="mb-1 text-xs font-medium text-orange-700 hover:underline dark:text-orange-400"
                >
                  {formatDayShort(n.day)} →
                </button>
                {n.content.trim() && (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">
                    <Highlight text={n.content} query={q} />
                  </p>
                )}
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
        </section>
      ))}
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
