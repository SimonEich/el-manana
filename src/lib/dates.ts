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
