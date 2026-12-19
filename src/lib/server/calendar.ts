import "server-only";
import ical, { type VEvent } from "node-ical";

/**
 * Termine aus abonnierten Kalendern (ICS-Links von Outlook, Google, iCloud …), nur lesend.
 * Die Links sind geheim – sie stehen nur in den Einstellungen des Nutzers (user_settings).
 */

export interface CalendarSource {
  name: string;
  url: string;
}

export interface CalendarEvent {
  title: string;
  /** ISO-Zeitpunkt, bei ganztägigen Terminen YYYY-MM-DD */
  start: string;
  /** ISO-Zeitpunkt, bei ganztägigen Terminen YYYY-MM-DD (exklusiv) */
  end: string;
  allDay: boolean;
  location?: string;
  calendar: string;
}

const MAX_BYTES = 8 * 1024 * 1024;
const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; text: string }>();

function normalizeUrl(raw: string): string {
  const url = raw.trim().replace(/^webcals?:\/\//i, "https://");
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Nur https-Links sind erlaubt.");
  return parsed.toString();
}

async function fetchIcs(rawUrl: string): Promise<string> {
  const url = normalizeUrl(rawUrl);
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store", redirect: "follow" });
  if (!res.ok) {
    if (res.status === 404 && /calendar\.google\.com\/calendar\/ical\/[^/]+\/public\//.test(url)) {
      throw new Error("Das ist die öffentliche Google-Adresse, der Kalender ist aber nicht öffentlich. Bitte die „Privatadresse im iCal-Format“ verwenden.");
    }
    throw new Error(`Kalender nicht erreichbar (HTTP ${res.status}).`);
  }
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("Kalender ist zu gross.");
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Das ist kein ICS-Kalender.");
  cache.set(url, { at: Date.now(), text });
  return text;
}

function str(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "val" in v) return String((v as { val: unknown }).val);
  return v == null ? "" : String(v);
}

/** Datum eines ganztägigen Termins (node-ical legt es auf lokale Mitternacht). */
function dateOnly(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Termine aller Kalender im Zeitraum [from, to] (YYYY-MM-DD, inklusive). */
export async function loadEvents(
  sources: CalendarSource[],
  from: string,
  to: string,
): Promise<{ events: CalendarEvent[]; errors: string[] }> {
  // grosszügig nach aussen erweitern (Zeitzonen); die Zuordnung zum Tag macht der Aufrufer
  const rangeFrom = new Date(`${from}T00:00:00Z`);
  rangeFrom.setUTCDate(rangeFrom.getUTCDate() - 1);
  const rangeTo = new Date(`${to}T23:59:59Z`);
  rangeTo.setUTCDate(rangeTo.getUTCDate() + 1);

  const events: CalendarEvent[] = [];
  const errors: string[] = [];

  await Promise.all(
    sources.map(async (source) => {
      try {
        const parsed = ical.sync.parseICS(await fetchIcs(source.url));
        for (const item of Object.values(parsed)) {
          if (!item || item.type !== "VEVENT") continue;
          const ev = item as VEvent;
          if (ev.status === "CANCELLED") continue;
          const instances = ical.expandRecurringEvent(ev, {
            from: rangeFrom,
            to: rangeTo,
            expandOngoing: true,
            maxIterations: 5000,
          });
          for (const inst of instances) {
            const end = inst.end ?? inst.start;
            events.push(
              inst.isFullDay
                ? {
                    title: str(inst.summary) || "(ohne Titel)",
                    start: dateOnly(inst.start),
                    end: dateOnly(end) > dateOnly(inst.start) ? dateOnly(end) : dateOnly(new Date(inst.start.getTime() + 86_400_000)),
                    allDay: true,
                    location: str(ev.location) || undefined,
                    calendar: source.name,
                  }
                : {
                    title: str(inst.summary) || "(ohne Titel)",
                    start: inst.start.toISOString(),
                    end: end.toISOString(),
                    allDay: false,
                    location: str(ev.location) || undefined,
                    calendar: source.name,
                  },
            );
          }
        }
      } catch (err) {
        errors.push(`${source.name}: ${err instanceof Error ? err.message : "Fehler beim Laden"}`);
      }
    }),
  );

  events.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
  return { events, errors };
}

/** Termine nach Tag (Zeitzone Europe/Zurich) – für den KI-Connector. */
export function eventsByDay(events: CalendarEvent[], days: string[], timeZone = "Europe/Zurich") {
  const dayOf = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const timeOf = new Intl.DateTimeFormat("de-CH", { timeZone, hour: "2-digit", minute: "2-digit" });
  const out = new Map<string, string[]>(days.map((d) => [d, []]));
  for (const e of events) {
    for (const d of days) {
      if (e.allDay) {
        if (e.start <= d && d < e.end) out.get(d)!.push(`ganztägig: ${e.title}`);
      } else if (dayOf.format(new Date(e.start)) === d) {
        out.get(d)!.push(`${timeOf.format(new Date(e.start))}–${timeOf.format(new Date(e.end))} ${e.title}`);
      }
    }
  }
  return out;
}
