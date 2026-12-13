/**
 * Employee-side availability.
 *
 * This is the other half of the problem: on which dates *can* a given person
 * work, and which of the reasons they cannot are negotiable.
 *
 * The distinction the whole engine rests on:
 *
 *   BLOCKED (hard)   approved leave, explicit unavailability, consumed comp-off,
 *                    a contractually FIXED weekly off, employment not yet started
 *                    -> the engine may never schedule work here.
 *
 *   MOVABLE (soft)   a PREFERRED weekly off
 *                    -> the engine may move it when client coverage demands it,
 *                       and records a soft violation when it does.
 *
 * A public holiday is *not* an employee-side block. Whether a person gets the
 * day off depends on the calendars of the brand-processes they serve: a 365-day
 * brand still needs staffing on Republic Day.
 */

import { dayOfWeek, isWithin } from "./calendar";
import type {
  AvailabilityException,
  CompOff,
  DayOfWeek,
  Employee,
  ISODate,
  LeaveRequest,
  WeeklyOffRule,
} from "./types";

export type BlockReason =
  | "APPROVED_LEAVE"
  | "UNAVAILABLE"
  | "COMP_OFF"
  | "FIXED_WEEKLY_OFF"
  | "NOT_YET_JOINED"
  | "INACTIVE";

export interface HardBlock {
  reason: BlockReason;
  detail: string;
  sourceId?: string;
}

export interface EmployeeAvailability {
  employeeId: string;
  /** date -> why the employee absolutely cannot work. */
  hardBlocks: Map<ISODate, HardBlock>;
  /** Weekdays the employee prefers off (movable). */
  preferredOffDays: Set<DayOfWeek>;
  /** Weekdays contractually off (immovable). */
  fixedOffDays: Set<DayOfWeek>;
  /** Dates where an AVAILABLE_OVERRIDE lets the employee work a preferred off. */
  availableOverrides: Set<ISODate>;
}

export interface AvailabilityIndex {
  byEmployee: Map<string, EmployeeAvailability>;
}

export function buildAvailabilityIndex(
  employees: Employee[],
  dates: ISODate[],
  weeklyOffRules: WeeklyOffRule[],
  leaveRequests: LeaveRequest[],
  compOffs: CompOff[],
  exceptions: AvailabilityException[],
): AvailabilityIndex {
  const byEmployee = new Map<string, EmployeeAvailability>();

  const rulesFor = new Map<string, WeeklyOffRule[]>();
  for (const r of weeklyOffRules) {
    const list = rulesFor.get(r.employeeId) ?? [];
    list.push(r);
    rulesFor.set(r.employeeId, list);
  }

  for (const emp of employees) {
    const rules = rulesFor.get(emp.id) ?? [];
    const fixedOffDays = new Set<DayOfWeek>(
      rules.filter((r) => r.kind === "FIXED").map((r) => r.dayOfWeek),
    );
    // Preferences come from both the explicit rule rows and the employee's own
    // stated preference list; rule rows win when a day is marked FIXED.
    const preferredOffDays = new Set<DayOfWeek>(
      [
        ...rules.filter((r) => r.kind === "PREFERRED").map((r) => r.dayOfWeek),
        ...emp.preferredWeeklyOffs,
      ].filter((d) => !fixedOffDays.has(d)),
    );

    const hardBlocks = new Map<ISODate, HardBlock>();

    if (emp.status !== "ACTIVE") {
      for (const d of dates) {
        hardBlocks.set(d, { reason: "INACTIVE", detail: `${emp.name} is not an active employee` });
      }
    }

    for (const d of dates) {
      if (d < emp.joinDate) {
        hardBlocks.set(d, {
          reason: "NOT_YET_JOINED",
          detail: `${emp.name} joins on ${emp.joinDate}`,
        });
      }
    }

    for (const d of dates) {
      if (fixedOffDays.has(dayOfWeek(d)) && !hardBlocks.has(d)) {
        hardBlocks.set(d, {
          reason: "FIXED_WEEKLY_OFF",
          detail: "Contractual fixed weekly off",
        });
      }
    }

    byEmployee.set(emp.id, {
      employeeId: emp.id,
      hardBlocks,
      preferredOffDays,
      fixedOffDays,
      availableOverrides: new Set<ISODate>(),
    });
  }

  // Approved leave outranks a weekly off as an explanation.
  for (const lv of leaveRequests) {
    if (lv.status !== "APPROVED") continue;
    const av = byEmployee.get(lv.employeeId);
    if (!av) continue;
    for (const d of dates) {
      if (isWithin(d, lv.startDate, lv.endDate)) {
        av.hardBlocks.set(d, {
          reason: lv.type === "COMP_OFF" ? "COMP_OFF" : "APPROVED_LEAVE",
          detail:
            lv.type === "COMP_OFF"
              ? "Approved comp-off"
              : `Approved ${lv.type.toLowerCase()} leave${lv.reason ? ` - ${lv.reason}` : ""}`,
          sourceId: lv.id,
        });
      }
    }
  }

  for (const co of compOffs) {
    if (co.status !== "CONSUMED" || !co.consumedOn) continue;
    const av = byEmployee.get(co.employeeId);
    if (!av) continue;
    if (dates.includes(co.consumedOn)) {
      av.hardBlocks.set(co.consumedOn, {
        reason: "COMP_OFF",
        detail: `Comp-off earned on ${co.earnedOn}`,
        sourceId: co.id,
      });
    }
  }

  for (const ex of exceptions) {
    const av = byEmployee.get(ex.employeeId);
    if (!av || !dates.includes(ex.date)) continue;
    if (ex.status === "UNAVAILABLE") {
      av.hardBlocks.set(ex.date, {
        reason: "UNAVAILABLE",
        detail: ex.reason ? `Unavailable - ${ex.reason}` : "Marked unavailable",
        sourceId: ex.id,
      });
    } else {
      av.availableOverrides.add(ex.date);
      // An override only lifts a *movable* block, never approved leave.
      const existing = av.hardBlocks.get(ex.date);
      if (existing && existing.reason === "FIXED_WEEKLY_OFF") av.hardBlocks.delete(ex.date);
    }
  }

  return { byEmployee };
}

export function isHardBlocked(
  index: AvailabilityIndex,
  employeeId: string,
  date: ISODate,
): HardBlock | null {
  return index.byEmployee.get(employeeId)?.hardBlocks.get(date) ?? null;
}

/** Maps a hard block onto the day type that should be written to the roster. */
export function dayTypeForBlock(reason: BlockReason) {
  switch (reason) {
    case "APPROVED_LEAVE":
      return "LEAVE" as const;
    case "COMP_OFF":
      return "COMP_OFF" as const;
    case "UNAVAILABLE":
    case "INACTIVE":
    case "NOT_YET_JOINED":
      return "UNAVAILABLE" as const;
    case "FIXED_WEEKLY_OFF":
      return "WEEKLY_OFF" as const;
  }
}

export function describeBlockReason(reason: BlockReason): string {
  switch (reason) {
    case "APPROVED_LEAVE":
      return "approved leave";
    case "UNAVAILABLE":
      return "marked unavailable";
    case "COMP_OFF":
      return "approved comp-off";
    case "FIXED_WEEKLY_OFF":
      return "a contractual fixed weekly off";
    case "NOT_YET_JOINED":
      return "not yet joined";
    case "INACTIVE":
      return "an inactive employee record";
  }
}
