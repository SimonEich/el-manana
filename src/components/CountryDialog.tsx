"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { addDays, formatDayShort, parseDay } from "@/lib/dates";
import { allCountries, countryName, flag, POPULAR, type Country } from "@/lib/countries";
import { locationForDay, recentCountries, setLocationRange } from "@/lib/repo";

/** Kleiner Knopf auf der Tagesseite: Flagge + Land, oder „Land?“. */
export function LocationChip({ day, onOpen }: { day: string; onOpen: () => void }) {
  const loc = useLiveQuery(() => locationForDay(day), [day]);
  return (
    <button
      type="button"
      onClick={onOpen}
      title="Aufenthaltsland"
      className="rounded-full border border-neutral-300 px-2 py-0.5 hover:border-orange-500 dark:border-neutral-700"
    >
      {loc ? (
        <>
          <span aria-hidden className="text-base leading-none">{flag(loc.country)}</span> {countryName(loc.country)}
        </>
      ) : (
        <>
          <span aria-hidden>🌍</span> Land?
        </>
      )}
    </button>
  );
}

function daysBetween(from: string, to: string) {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000) + 1;
}

/**
 * Land für einen Tag oder einen Zeitraum festlegen.
 * Der Zeitraum ist immer änderbar – so lassen sich längere Aufenthalte planen.
 */
export default function CountryDialog({
  from: initialFrom,
  to: initialTo,
  onClose,
}: {
  from: string;
  to: string;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const recent = useLiveQuery(() => recentCountries(), []);

  const countries = useMemo(() => allCountries(), []);
  const byCode = useMemo(() => new Map(countries.map((c) => [c.code, c])), [countries]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const validRange = Boolean(from && to && from <= to && daysBetween(from, to) <= 400);
  const count = validRange ? daysBetween(from, to) : 0;

  const q = query.trim().toLowerCase();
  const filtered = q ? countries.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q) : [];
  const quick = [...new Set([...(recent ?? []), ...POPULAR])].slice(0, 12).map((code) => byCode.get(code)).filter(Boolean) as Country[];

  async function apply(country: string | null) {
    if (!validRange || busy) return;
    setBusy(true);
    await setLocationRange(from, to, country);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onPointerDown={onClose}>
      <div
        role="dialog"
        aria-label="Aufenthaltsland"
        onPointerDown={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-md flex-col gap-4 overflow-hidden rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl dark:bg-neutral-900"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Wo bist du?</h2>
          <button type="button" onClick={onClose} aria-label="Schließen" className="text-xl leading-none text-neutral-500">
            ×
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-neutral-500">Von</span>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                setFrom(v);
                if (to < v) setTo(v);
              }}
              className="rounded-lg border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-neutral-500">Bis</span>
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => e.target.value && setTo(e.target.value)}
              className="rounded-lg border border-neutral-300 bg-transparent px-2 py-1.5 dark:border-neutral-700"
            />
          </label>
        </div>
        <div className="-mt-2 flex flex-wrap gap-2 text-xs">
          {[
            ["Nur dieser Tag", 0],
            ["1 Woche", 6],
            ["2 Wochen", 13],
            ["1 Monat", 29],
          ].map(([label, plus]) => (
            <button
              key={label}
              type="button"
              onClick={() => setTo(addDays(from, plus as number))}
              className="rounded-full border border-neutral-300 px-2 py-0.5 text-neutral-600 hover:border-orange-500 dark:border-neutral-700 dark:text-neutral-300"
            >
              {label}
            </button>
          ))}
        </div>
        <p className="-mt-2 text-xs text-neutral-500">
          {validRange
            ? count === 1
              ? `Gilt für ${formatDayShort(from)}.`
              : `Gilt für ${count} Tage (${formatDayShort(from)} – ${formatDayShort(to)}).`
            : "Bitte einen gültigen Zeitraum wählen (max. 400 Tage)."}
        </p>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Land suchen …"
          className="rounded-lg border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-orange-500 dark:border-neutral-700"
        />

        <div className="-mx-1 flex-1 overflow-y-auto px-1">
          <ul className="grid grid-cols-2 gap-1.5">
            {(q ? filtered : quick).map((c) => (
              <li key={c.code}>
                <button
                  type="button"
                  disabled={!validRange || busy}
                  onClick={() => apply(c.code)}
                  className="flex w-full items-center gap-2 rounded-lg border border-neutral-200 px-2 py-2 text-left text-sm hover:border-orange-500 hover:bg-orange-500/10 disabled:opacity-40 dark:border-neutral-800"
                >
                  <span className="text-xl" aria-hidden>
                    {c.flag}
                  </span>
                  <span className="truncate">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {q && filtered.length === 0 && <p className="py-4 text-center text-sm text-neutral-500">Kein Land gefunden.</p>}
          {!q && <p className="mt-2 text-xs text-neutral-500">Andere Länder über die Suche.</p>}
        </div>

        <button
          type="button"
          disabled={!validRange || busy}
          onClick={() => apply(null)}
          className="self-start text-sm text-neutral-500 hover:text-red-600 disabled:opacity-40"
        >
          Eintrag für diesen Zeitraum entfernen
        </button>
      </div>
    </div>
  );
}
