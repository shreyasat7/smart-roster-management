/** Presentation helpers. Pure, so they can be used on the server or client. */

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WEEKDAY_LONG = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

export function dayOfWeek(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isWeekend(date: string): boolean {
  const d = dayOfWeek(date);
  return d === 0 || d === 6;
}

export function dayNum(date: string): string {
  return date.slice(8, 10);
}

export function formatDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`;
}

export function formatDateLong(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });
}

export function monthLabel(month: string): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function monthDates(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function currentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Minutes past midnight as `09:30`. */
export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function shiftWindow(shift: { startMinute: number; endMinute: number }): string {
  return `${minutesToTime(shift.startMinute)}-${minutesToTime(shift.endMinute)}`;
}

/** "0,6" -> "Sun, Sat"; "" -> "None". */
export function dayListLabel(days: string): string {
  if (!days) return "None";
  return days
    .split(",")
    .filter(Boolean)
    .map((d) => WEEKDAY_SHORT[Number(d)] ?? d)
    .join(", ");
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const secs = Math.round((Date.now() - then) / 1000);
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function pct(value: number, digits = 0): string {
  return `${value.toFixed(digits)}%`;
}

export function plural(n: number, one: string, many?: string): string {
  return `${n} ${n === 1 ? one : (many ?? `${one}s`)}`;
}

export const CALENDAR_LABELS: Record<string, string> = {
  ALL_DAYS_365: "365 days",
  ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS: "Daily, holidays off",
  SUNDAY_AND_PUBLIC_HOLIDAYS_OFF: "Sun + holidays off",
  WEEKDAYS_ONLY: "Mon-Fri",
  CUSTOM: "Custom days",
};

export const DAY_TYPE_LABELS: Record<string, string> = {
  WORK: "Working",
  WEEKLY_OFF: "Weekly off",
  PUBLIC_HOLIDAY: "Public holiday",
  LEAVE: "Leave",
  COMP_OFF: "Comp-off",
  UNAVAILABLE: "Unavailable",
};
