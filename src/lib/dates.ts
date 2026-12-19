/** Datumswerte als "YYYY-MM-DD" in lokaler Zeit. */

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function toDayString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function today(): string {
  return toDayString(new Date());
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return toDayString(d);
}

export function isWeekend(day: string): boolean {
  const wd = parseDay(day).getDay();
  return wd === 0 || wd === 6;
}

/** ISO-Kalenderwoche */
export function isoWeek(day: string): number {
  const d = parseDay(day);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const jan4 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}

export function formatDayLong(day: string): string {
  return parseDay(day).toLocaleDateString("de-CH", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function formatDayShort(day: string): string {
  return parseDay(day).toLocaleDateString("de-CH", { weekday: "short", day: "2-digit", month: "2-digit" });
}

/** Montag der Woche, in der `day` liegt. */
export function weekStart(day: string): string {
  const offset = (parseDay(day).getDay() + 6) % 7;
  return addDays(day, -offset);
}

/** Die 7 Tage (Mo–So) der Woche von `day`. */
export function weekDays(day: string): string[] {
  const start = weekStart(day);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function formatRange(from: string, to: string): string {
  const f = parseDay(from).toLocaleDateString("de-CH", { day: "numeric", month: "short" });
  const t = parseDay(to).toLocaleDateString("de-CH", { day: "numeric", month: "short", year: "numeric" });
  return `${f} – ${t}`;
}

/** Erster Tag des Monats von `day`. */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** Letzter Tag des Monats von `day`. */
export function monthEnd(day: string): string {
  const d = parseDay(monthStart(day));
  return toDayString(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/** Gleicher Tag (bzw. Monatsende) n Monate später/früher. */
export function addMonths(day: string, n: number): string {
  const d = parseDay(day);
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return toDayString(new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last)));
}

/** Kalenderraster des Monats: ganze Wochen Mo–So, Tage außerhalb des Monats inklusive. */
export function monthGrid(day: string): string[][] {
  const first = monthStart(day);
  const last = monthEnd(day);
  const weeks: string[][] = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return weeks;
}

export function formatMonth(day: string, withYear = true): string {
  return parseDay(day).toLocaleDateString("de-CH", withYear ? { month: "long", year: "numeric" } : { month: "long" });
}

/** ISO-Wochentag: 1 = Montag … 7 = Sonntag. */
export function isoWeekday(day: string): number {
  const d = parseDay(day).getDay();
  return d === 0 ? 7 : d;
}

export const WEEKDAY_NAMES = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const WEEKDAY_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
