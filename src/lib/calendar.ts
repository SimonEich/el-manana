"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { toDayString } from "./dates";
import { getSetting, setSetting } from "./repo";

/** Abonnierte Kalender (ICS-Links), nur lesend. */
export interface CalendarSource {
  name: string;
  url: string;
}
export interface CalendarSettings {
  sources: CalendarSource[];
}

export interface CalendarEvent {
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  calendar: string;
}

const SETTING = "calendars";
const STORE_PREFIX = "el-manana-cal:";

export function getCalendarSettings() {
  return getSetting<CalendarSettings>(SETTING);
}

export function saveCalendarSettings(settings: CalendarSettings) {
  return setSetting(SETTING, settings);
}

// Zuletzt geladene Termine: im Speicher und (für offline) im localStorage
const memory = new Map<string, { events: CalendarEvent[]; errors: string[] }>();

function readStored(key: string) {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + key);
    return raw ? (JSON.parse(raw) as { events: CalendarEvent[]; errors: string[] }) : undefined;
  } catch {
    return undefined;
  }
}

function writeStored(key: string, value: { events: CalendarEvent[]; errors: string[] }) {
  try {
    // nur wenige Zeiträume behalten
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(STORE_PREFIX));
    if (keys.length > 12) keys.slice(0, keys.length - 12).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(STORE_PREFIX + key, JSON.stringify(value));
  } catch {
    /* Speicher voll – egal */
  }
}

/** Termine im Zeitraum. configured = false, wenn kein Kalender verbunden ist. */
export function useCalendarEvents(from: string, to: string) {
  const settings = useLiveQuery(() => getCalendarSettings(), []);
  const sources = settings?.sources ?? [];
  const key = sources.length ? `${from}|${to}|${sources.map((s) => s.url).join(",")}` : null;
  const [loaded, setLoaded] = useState<{ key: string; events: CalendarEvent[]; errors: string[] } | null>(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/calendar?from=${from}&to=${to}`, { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
        return (await res.json()) as { events: CalendarEvent[]; errors: string[] };
      })
      .then((data) => {
        memory.set(key, data);
        writeStored(key, data);
        if (!cancelled) setLoaded({ key, ...data });
      })
      .catch((err: Error) => {
        const fallback = memory.get(key) ?? readStored(key);
        const offline = typeof navigator !== "undefined" && !navigator.onLine;
        const note = offline ? "Offline – Termine vom letzten Laden." : `Termine konnten nicht geladen werden (${err.message}).`;
        if (!cancelled) setLoaded({ key, events: fallback?.events ?? [], errors: [note] });
      });
    return () => {
      cancelled = true;
    };
  }, [key, from, to]);

  const current = key ? (loaded?.key === key ? loaded : (memory.get(key) ?? readStored(key))) : undefined;
  return {
    configured: settings === undefined ? undefined : sources.length > 0,
    events: current?.events,
    errors: current?.errors ?? [],
  };
}

/** Termine eines Tages (in der Zeitzone des Geräts), ganztägige zuerst. */
export function eventsForDay(events: CalendarEvent[] | undefined, day: string): CalendarEvent[] {
  if (!events) return [];
  return events.filter((e) => {
    if (e.allDay) return e.start <= day && day < e.end;
    const startDay = toDayString(new Date(e.start));
    const endDay = toDayString(new Date(new Date(e.end).getTime() - 1));
    return startDay <= day && day <= endDay;
  });
}

const timeFmt = new Intl.DateTimeFormat("de-CH", { hour: "2-digit", minute: "2-digit" });

/** „09:00–10:00“, „ab 22:00“, „bis 08:00“ oder „ganztägig“. */
export function eventTime(e: CalendarEvent, day: string): string {
  if (e.allDay) return "ganztägig";
  const s = new Date(e.start);
  const end = new Date(e.end);
  const startsToday = toDayString(s) === day;
  const endsToday = toDayString(new Date(end.getTime() - 1)) === day;
  if (startsToday && endsToday) return `${timeFmt.format(s)}–${timeFmt.format(end)}`;
  if (startsToday) return `ab ${timeFmt.format(s)}`;
  if (endsToday) return `bis ${timeFmt.format(end)}`;
  return "ganztägig";
}
