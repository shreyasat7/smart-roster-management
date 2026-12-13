/**
 * Calendar primitives.
 *
 * All date handling in the system funnels through this module. Dates are
 * `YYYY-MM-DD` strings and all arithmetic is done on UTC-anchored Date objects
 * purely as an intermediate, so results never shift with the host time zone.
 */

import type { DayOfWeek, ISODate, ISOMonth } from "./types";

const MS_PER_DAY = 86_400_000;

export function toUTC(date: ISODate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function fromUTC(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return fromUTC(toUTC(value)) === value;
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromUTC(new Date(toUTC(date).getTime() + days * MS_PER_DAY));
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / MS_PER_DAY);
}

export function dayOfWeek(date: ISODate): DayOfWeek {
  return toUTC(date).getUTCDay() as DayOfWeek;
}

export function isWeekend(date: ISODate): boolean {
  const d = dayOfWeek(date);
  return d === 0 || d === 6;
}

export function isSunday(date: ISODate): boolean {
  return dayOfWeek(date) === 0;
}

export function monthOf(date: ISODate): ISOMonth {
  return date.slice(0, 7);
}

export function daysInMonth(month: ISOMonth): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Every date of the month, ascending. */
export function monthDates(month: ISOMonth): ISODate[] {
  const [y, m] = month.split("-").map(Number);
  const n = daysInMonth(month);
  const out: ISODate[] = [];
  for (let d = 1; d <= n; d++) {
    out.push(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return out;
}

export function monthStart(month: ISOMonth): ISODate {
  return `${month}-01`;
}

export function monthEnd(month: ISOMonth): ISODate {
  return `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
}

export function addMonths(month: ISOMonth, delta: number): ISOMonth {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

/** Inclusive range check. */
export function isWithin(date: ISODate, from: ISODate, to: ISODate | null): boolean {
  if (date < from) return false;
  if (to && date > to) return false;
  return true;
}

/**
 * ISO-8601 week key (`2026-W03`) used to bucket days for weekly-off quota
 * checks. Weeks run Monday to Sunday, which matters because a quota of "one
 * off per week" has to agree with whatever week boundary the manager assumes.
 */
export function isoWeekKey(date: ISODate): string {
  const d = toUTC(date);
  const day = d.getUTCDay() || 7; // Mon=1..Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Monday of the ISO week containing `date`. */
export function isoWeekStart(date: ISODate): ISODate {
  const dow = dayOfWeek(date);
  const back = dow === 0 ? 6 : dow - 1;
  return addDays(date, -back);
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export function weekdayName(d: DayOfWeek): string {
  return WEEKDAY_NAMES[d];
}

export function weekdayShort(d: DayOfWeek): string {
  return WEEKDAY_NAMES[d].slice(0, 3);
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function monthLabel(month: ISOMonth): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export function formatDateShort(date: ISODate): string {
  const d = toUTC(date);
  return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()].slice(0, 3)}`;
}

export function formatDateLong(date: ISODate): string {
  const d = toUTC(date);
  return `${weekdayShort(d.getUTCDay() as DayOfWeek)}, ${d.getUTCDate()} ${
    MONTH_NAMES[d.getUTCMonth()]
  } ${d.getUTCFullYear()}`;
}

/** Parse the comma separated weekday storage format, e.g. "0,6". */
export function parseDayList(value: string | null | undefined): DayOfWeek[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6) as DayOfWeek[];
}

export function serializeDayList(days: DayOfWeek[]): string {
  return [...new Set(days)].sort((a, b) => a - b).join(",");
}
