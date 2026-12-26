"use client";

import { useState } from "react";
import { linkEmoji, linkLabel, mergeLinks, normalizeUrl, type Link } from "@/lib/links";

/** Links als Buttons (öffnen in einem neuen Tab). */
export function LinkButtons({ links }: { links: Link[] }) {
  if (links.length === 0) return null;
  return (
    <div className="flex max-w-full flex-wrap gap-1.5">
      {links.map((link) => (
        <a
          key={link.url}
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          title={link.url}
          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-500/10 px-2 py-1 text-xs font-medium text-orange-800 hover:border-orange-500 hover:bg-orange-500/20 dark:text-orange-300"
        >
          <span aria-hidden className="emoji">
            {linkEmoji(link)}
          </span>
          <span className="truncate">{linkLabel(link)}</span>
          <span aria-hidden className="opacity-60">
            ↗
          </span>
        </a>
      ))}
    </div>
  );
}

/** Links hinzufügen, umbenennen und entfernen. Speichert jede Änderung sofort. */
export function LinkEditor({ links, onChange }: { links: Link[]; onChange: (links: Link[]) => void }) {
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [invalid, setInvalid] = useState(false);

  const field =
    "w-full min-w-0 rounded-lg border border-neutral-300 bg-transparent px-2 py-1.5 text-sm outline-none focus:border-orange-500 dark:border-neutral-700";

  return (
    <div className="flex flex-col gap-3 p-3">
      {links.map((link) => (
        <div key={link.url} className="flex items-center gap-2">
          <span aria-hidden className="emoji">
            {linkEmoji(link)}
          </span>
          <input
            defaultValue={link.label ?? ""}
            placeholder={linkLabel({ url: link.url })}
            title={link.url}
            aria-label={`Name für ${link.url}`}
            maxLength={80}
            onBlur={(e) => {
              const next = e.target.value.trim() || null;
              if (next !== (link.label ?? null)) onChange(links.map((l) => (l.url === link.url ? { ...l, label: next } : l)));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className={field}
          />
          <button
            type="button"
            onClick={() => onChange(links.filter((l) => l.url !== link.url))}
            aria-label={`${linkLabel(link)} entfernen`}
            className="px-1 text-lg leading-none text-neutral-400 hover:text-red-600"
          >
            ×
          </button>
        </div>
      ))}
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const clean = normalizeUrl(url);
          if (!clean) {
            setInvalid(true);
            return;
          }
          onChange(mergeLinks(links, [{ url: clean, label: label.trim() || null }]));
          setUrl("");
          setLabel("");
        }}
      >
        <input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setInvalid(false);
          }}
          autoFocus
          inputMode="url"
          placeholder="Link einfügen"
          aria-label="Adresse"
          aria-invalid={invalid}
          className={field}
        />
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name (freiwillig)" aria-label="Name des Links" maxLength={80} className={field} />
        {invalid && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            Das ist keine gültige Webadresse.
          </p>
        )}
        <button
          type="submit"
          disabled={!url.trim()}
          className="rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-40"
        >
          Hinzufügen
        </button>
      </form>
    </div>
  );
}
