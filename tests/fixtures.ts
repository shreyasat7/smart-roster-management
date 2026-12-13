/**
 * Hand-built scheduling contexts for tests.
 *
 * These deliberately do not come from the database or the seed script: the
 * engine and validator must be provable from first principles on inputs a
 * human can read in full.
 */

import { monthDates } from "@/core/calendar";
import {
  DEFAULT_ENGINE_CONFIG,
  type Assignment,
  type BrandProcess,
  type DayOfWeek,
  type Employee,
  type EngineConfig,
  type ISOMonth,
  type SchedulingContext,
  type Shift,
} from "@/core/types";

export const MONTH: ISOMonth = "2026-03"; // 31 days, starts on a Sunday

export const SHIFT_DAY: Shift = {
  id: "sh-day",
  code: "DAY",
  name: "Day (09:00-18:00)",
  startMinute: 540,
  endMinute: 1080,
  crossesMidnight: false,
};

export const SHIFT_NIGHT: Shift = {
  id: "sh-night",
  code: "NIGHT",
  name: "Night (22:00-07:00)",
  startMinute: 1320,
  endMinute: 420,
  crossesMidnight: true,
};

export function employee(
  id: string,
  overrides: Partial<Employee> = {},
): Employee {
  return {
    id,
    empCode: id.toUpperCase(),
    name: `Employee ${id}`,
    podId: "pod-1",
    role: "AGENT",
    status: "ACTIVE",
    joinDate: "2020-01-01",
    maxDailyAssignments: 3,
    maxConsecutiveWorkDays: 6,
    weeklyOffQuota: 1,
    preferredWeeklyOffs: [0] as DayOfWeek[],
    preferredShiftId: null,
    avoidWeekendWork: false,
    ...overrides,
  };
}

export function brandProcess(
  id: string,
  overrides: Partial<BrandProcess> = {},
): BrandProcess {
  return {
    id,
    brandId: "brand-1",
    processId: "proc-cs",
    shiftId: SHIFT_DAY.id,
    calendarType: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS",
    customOperatingDays: [1, 2, 3, 4, 5] as DayOfWeek[],
    minStaffPerDay: 1,
    minStaffWeekend: null,
    requiresDedicatedAgent: null,
    active: true,
    ...overrides,
  };
}

export function assignment(employeeId: string, brandProcessId: string): Assignment {
  return {
    id: `as-${employeeId}-${brandProcessId}`,
    employeeId,
    brandProcessId,
    isPrimary: true,
    effectiveFrom: "2020-01-01",
    effectiveTo: null,
  };
}

export interface BuildCtxArgs {
  month?: ISOMonth;
  employees: Employee[];
  brandProcesses: BrandProcess[];
  assignments: Assignment[];
  config?: Partial<EngineConfig>;
  brands?: SchedulingContext["brands"];
  processes?: SchedulingContext["processes"];
  shifts?: Shift[];
  skills?: SchedulingContext["skills"];
  weeklyOffRules?: SchedulingContext["weeklyOffRules"];
  coverageOverrides?: SchedulingContext["coverageOverrides"];
  publicHolidays?: SchedulingContext["publicHolidays"];
  leaveRequests?: SchedulingContext["leaveRequests"];
  compOffs?: SchedulingContext["compOffs"];
  availabilityExceptions?: SchedulingContext["availabilityExceptions"];
}

export function buildCtx(args: BuildCtxArgs): SchedulingContext {
  const month = args.month ?? MONTH;
  const brandIds = [...new Set(args.brandProcesses.map((b) => b.brandId))];
  const processIds = [...new Set(args.brandProcesses.map((b) => b.processId))];

  return {
    month,
    dates: monthDates(month),
    config: { ...DEFAULT_ENGINE_CONFIG, ...args.config },
    pods: [{ id: "pod-1", code: "POD1", name: "Pod One", podLeadId: null }],
    employees: args.employees,
    brands:
      args.brands ??
      brandIds.map((id) => ({
        id,
        code: id.toUpperCase(),
        name: `Brand ${id}`,
        podId: "pod-1",
        tier: "GROWTH" as const,
        status: "ACTIVE" as const,
      })),
    processes:
      args.processes ??
      processIds.map((id) => ({
        id,
        code: id.toUpperCase(),
        name: `Process ${id}`,
        requiresDedicatedAgent: false,
      })),
    brandProcesses: args.brandProcesses,
    shifts: args.shifts ?? [SHIFT_DAY, SHIFT_NIGHT],
    assignments: args.assignments,
    skills: args.skills ?? [],
    weeklyOffRules: args.weeklyOffRules ?? [],
    coverageOverrides: args.coverageOverrides ?? [],
    publicHolidays: args.publicHolidays ?? [],
    leaveRequests: args.leaveRequests ?? [],
    compOffs: args.compOffs ?? [],
    availabilityExceptions: args.availabilityExceptions ?? [],
  };
}

/** Convenience: the roster snapshot shape the validator wants. */
export function snapshotOf(roster: { month: string; days: unknown[] }) {
  return { month: roster.month, days: roster.days as never };
}
