/**
 * Brand-process operating calendars.
 *
 * This is the half of the problem that is about the *client*: on which dates
 * does this brand-process need to be staffed, and by how many people. It knows
 * nothing about employees. Employee-side availability is computed separately in
 * `availability.ts`. Keeping the two apart is what makes it possible to answer
 * "the brand is open but nobody is available" as a distinct, explainable state
 * rather than as a silent gap.
 */

import { dayOfWeek, isSunday } from "./calendar";
import type {
  BrandProcess,
  CoverageOverride,
  DayOfWeek,
  ISODate,
  PublicHoliday,
} from "./types";

export interface HolidayIndex {
  /** Mandatory holidays only - optional/restricted holidays never close a calendar. */
  closing: Set<ISODate>;
  byDate: Map<ISODate, PublicHoliday>;
}

export function buildHolidayIndex(holidays: PublicHoliday[]): HolidayIndex {
  const closing = new Set<ISODate>();
  const byDate = new Map<ISODate, PublicHoliday>();
  for (const h of holidays) {
    byDate.set(h.date, h);
    if (!h.isOptional) closing.add(h.date);
  }
  return { closing, byDate };
}

/** Does this brand-process operate on this date? */
export function isOperatingDay(
  bp: BrandProcess,
  date: ISODate,
  holidays: HolidayIndex,
): boolean {
  if (!bp.active) return false;
  const isHoliday = holidays.closing.has(date);
  const dow = dayOfWeek(date);

  switch (bp.calendarType) {
    case "ALL_DAYS_365":
      return true;
    case "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS":
      return !isHoliday;
    case "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF":
      return !isHoliday && !isSunday(date);
    case "WEEKDAYS_ONLY":
      return !isHoliday && dow >= 1 && dow <= 5;
    case "CUSTOM":
      return !isHoliday && bp.customOperatingDays.includes(dow);
    default:
      return false;
  }
}

/**
 * Minimum staffing for a brand-process on a date.
 * Precedence: exact-date override > weekday override > weekend baseline > baseline.
 */
export function requiredStaff(
  bp: BrandProcess,
  date: ISODate,
  overrides: CoverageOverride[],
): number {
  const exact = overrides.find((o) => o.brandProcessId === bp.id && o.date === date);
  if (exact) return exact.minStaff;

  const dow = dayOfWeek(date);
  const weekday = overrides.find(
    (o) => o.brandProcessId === bp.id && o.date === null && o.dayOfWeek === dow,
  );
  if (weekday) return weekday.minStaff;

  if ((dow === 0 || dow === 6) && bp.minStaffWeekend != null) return bp.minStaffWeekend;
  return bp.minStaffPerDay;
}

export interface DemandCell {
  brandProcessId: string;
  date: ISODate;
  required: number;
}

/** Every (brand-process, date) cell that needs staffing in the month. */
export function buildDemand(
  brandProcesses: BrandProcess[],
  dates: ISODate[],
  holidays: HolidayIndex,
  overrides: CoverageOverride[],
): DemandCell[] {
  const cells: DemandCell[] = [];
  for (const bp of [...brandProcesses].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const date of dates) {
      if (!isOperatingDay(bp, date, holidays)) continue;
      const required = requiredStaff(bp, date, overrides);
      if (required <= 0) continue;
      cells.push({ brandProcessId: bp.id, date, required });
    }
  }
  return cells;
}

export function describeCalendar(bp: BrandProcess): string {
  switch (bp.calendarType) {
    case "ALL_DAYS_365":
      return "365 days - operates on Sundays and public holidays";
    case "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS":
      return "All days except public holidays";
    case "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF":
      return "Sundays and public holidays off";
    case "WEEKDAYS_ONLY":
      return "Weekdays only (Mon-Fri), public holidays off";
    case "CUSTOM": {
      const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const days = bp.customOperatingDays.map((d: DayOfWeek) => names[d]).join(", ");
      return `Custom: ${days || "no days"} - public holidays off`;
    }
    default:
      return bp.calendarType;
  }
}

/**
 * Does this brand-process need an agent's undivided attention? A per-brand
 * override wins over the process default, so one client can demand dedicated
 * cover for a process another client is happy to share.
 */
export function requiresDedicated(
  bp: BrandProcess,
  processById: Map<string, { requiresDedicatedAgent: boolean }>,
): boolean {
  return bp.requiresDedicatedAgent ?? processById.get(bp.processId)?.requiresDedicatedAgent ?? false;
}

/**
 * Would adding `candidate` to an employee who already holds `held` on the same
 * day create a double booking? True when both demand dedicated attention and
 * their shift windows overlap.
 */
export function dedicationClash(
  candidate: BrandProcess,
  held: BrandProcess[],
  processById: Map<string, { requiresDedicatedAgent: boolean }>,
  shiftById: Map<string, { startMinute: number; endMinute: number; crossesMidnight: boolean }>,
): boolean {
  if (!requiresDedicated(candidate, processById)) return false;
  const cs = shiftById.get(candidate.shiftId);
  if (!cs) return false;
  for (const other of held) {
    if (other.id === candidate.id) continue;
    if (!requiresDedicated(other, processById)) continue;
    const os = shiftById.get(other.shiftId);
    if (os && shiftsOverlap(cs, os)) return true;
  }
  return false;
}

/** Do two shift windows overlap? Handles windows that cross midnight. */
export function shiftsOverlap(
  a: { startMinute: number; endMinute: number; crossesMidnight: boolean },
  b: { startMinute: number; endMinute: number; crossesMidnight: boolean },
): boolean {
  const spans = (s: typeof a): [number, number][] =>
    s.crossesMidnight || s.endMinute <= s.startMinute
      ? [
          [s.startMinute, 1440],
          [0, s.endMinute],
        ]
      : [[s.startMinute, s.endMinute]];

  for (const [as, ae] of spans(a)) {
    for (const [bs, be] of spans(b)) {
      if (as < be && bs < ae) return true;
    }
  }
  return false;
}
