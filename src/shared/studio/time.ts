/** Calendar maths in the studio timezone (Asia/Manila by default). Shared by the server and the browser. */

/** Calendar parts of an instant in a timezone. */
export function partsIn(d: Date, tz: string): { y: number; m: number; d: number; wd: number; h: number; min: number } {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(String(p.weekday));
  return { y: +p.year, m: +p.month, d: +p.day, wd, h: +p.hour, min: +p.minute };
}

/** The instant a wall-clock time happens in a timezone (works for any IANA zone, no DST assumptions for Asia/Manila). */
export function zonedTime(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const seen = partsIn(new Date(guess), tz);
  const shown = Date.UTC(seen.y, seen.m - 1, seen.d, seen.h, seen.min);
  return new Date(guess - (shown - guess));
}

/** Monday 00:00 of the week containing `d`, in the timezone. */
export function weekStart(d: Date, tz: string): Date {
  const p = partsIn(d, tz);
  const monday = new Date(Date.UTC(p.y, p.m - 1, p.d - p.wd));
  return zonedTime(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 0, 0, tz);
}

/** "2026-12" style key of the month (or ISO week Monday "2026-11-30") a date falls in. */
export const monthKey = (d: Date, tz: string): string => {
  const p = partsIn(d, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}`;
};
export const weekKey = (d: Date, tz: string): string => {
  const w = partsIn(weekStart(d, tz), tz);
  return `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
};

/** Midnight (the start) of the day an instant falls on, in the timezone. */
export function dayStart(d: Date, tz: string): Date {
  const p = partsIn(d, tz);
  return zonedTime(p.y, p.m, p.d, 0, 0, tz);
}

/** Add whole calendar days in the timezone (keeps the wall-clock time). */
export function addDays(d: Date, days: number, tz: string): Date {
  const p = partsIn(d, tz);
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return zonedTime(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), p.h, p.min, tz);
}

/** First day of the month containing d, and how many days the month has. */
export function monthSpan(d: Date, tz: string): { start: Date; days: number } {
  const p = partsIn(d, tz);
  return { start: zonedTime(p.y, p.m, 1, 0, 0, tz), days: new Date(Date.UTC(p.y, p.m, 0)).getUTCDate() };
}
