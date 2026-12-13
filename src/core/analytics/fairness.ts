/**
 * Workforce fairness analytics.
 *
 * Answers the questions a pod lead actually asks at the end of the month:
 * who worked the most, who never got their preferred off, who has been on a
 * long unbroken run, and is weekend duty rotating?
 */

import { dayOfWeek, isoWeekKey, weekdayName } from "../calendar";
import { buildAvailabilityIndex } from "../availability";
import type {
  DayOfWeek,
  ISODate,
  RosterSnapshot,
  SchedulingContext,
} from "../types";

export interface EmployeeFairness {
  employeeId: string;
  empCode: string;
  name: string;
  podId: string;
  workDays: number;
  offDays: number;
  leaveDays: number;
  holidayDays: number;
  assignmentCount: number;
  distinctBrandProcesses: number;
  weekendWorkDays: number;
  longestRun: number;
  maxConsecutiveLimit: number;
  consecutiveBreached: boolean;
  preferredOffDays: DayOfWeek[];
  preferredOffGranted: number;
  preferredOffMissed: number;
  weeklyOffQuota: number;
  weeksBelowQuota: number;
  backfillDays: number;
  /** Working days as a share of the month, for a quick utilisation read. */
  utilisationPct: number;
}

export interface FairnessReport {
  month: string;
  employees: EmployeeFairness[];
  team: {
    meanWorkDays: number;
    minWorkDays: number;
    maxWorkDays: number;
    spreadWorkDays: number;
    meanWeekendDays: number;
    giniWorkDays: number;
    preferenceSatisfactionPct: number;
    employeesOverConsecutiveLimit: number;
    employeesBelowOffQuota: number;
  };
}

/** Gini coefficient: 0 = perfectly even, 1 = maximally unequal. */
function gini(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const total = sorted.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  let cum = 0;
  for (let i = 0; i < n; i++) cum += (i + 1) * sorted[i];
  return Math.round(((2 * cum) / (n * total) - (n + 1) / n) * 1000) / 1000;
}

export function buildFairnessReport(
  ctx: SchedulingContext,
  snapshot: RosterSnapshot,
): FairnessReport {
  const availability = buildAvailabilityIndex(
    ctx.employees,
    ctx.dates,
    ctx.weeklyOffRules,
    ctx.leaveRequests,
    ctx.compOffs,
    ctx.availabilityExceptions,
  );

  const byKey = new Map<string, (typeof snapshot.days)[number]>();
  for (const d of snapshot.days) byKey.set(`${d.employeeId}|${d.date}`, d);

  const weekendDates = ctx.dates.filter((d) => {
    const w = dayOfWeek(d);
    return w === 0 || w === 6;
  });
  const weeks = [...new Set(ctx.dates.map((d) => isoWeekKey(d)))].sort();

  const employees: EmployeeFairness[] = [];

  for (const emp of [...ctx.employees].sort((a, b) => a.empCode.localeCompare(b.empCode))) {
    if (emp.status !== "ACTIVE") continue;
    const av = availability.byEmployee.get(emp.id);
    const preferred = [...(av?.preferredOffDays ?? new Set<DayOfWeek>())].sort();

    let workDays = 0;
    let offDays = 0;
    let leaveDays = 0;
    let holidayDays = 0;
    let assignmentCount = 0;
    let backfillDays = 0;
    const bpSet = new Set<string>();
    let run = 0;
    let longestRun = 0;

    for (const d of ctx.dates) {
      const day = byKey.get(`${emp.id}|${d}`);
      const type = day?.dayType;
      if (type === "WORK") {
        workDays++;
        run++;
        longestRun = Math.max(longestRun, run);
        assignmentCount += day!.assignments.length;
        for (const a of day!.assignments) bpSet.add(a.brandProcessId);
        if (day!.assignments.some((a) => a.isBackfill)) backfillDays++;
      } else {
        run = 0;
        if (type === "LEAVE" || type === "COMP_OFF") leaveDays++;
        else if (type === "PUBLIC_HOLIDAY") holidayDays++;
        else offDays++;
      }
    }

    const weekendWorkDays = weekendDates.filter(
      (d) => byKey.get(`${emp.id}|${d}`)?.dayType === "WORK",
    ).length;

    let granted = 0;
    let missed = 0;
    if (preferred.length) {
      for (const d of ctx.dates) {
        if (!preferred.includes(dayOfWeek(d))) continue;
        const type = byKey.get(`${emp.id}|${d}`)?.dayType;
        // Any non-working day honours the preference - leave and public
        // holidays count too, because the employee did get the day.
        if (type === "WORK") missed++;
        else granted++;
      }
    }

    let weeksBelowQuota = 0;
    for (const w of weeks) {
      const inWeek = ctx.dates.filter((d) => isoWeekKey(d) === w);
      if (inWeek.length < 4) continue;
      const offs = inWeek.filter((d) => {
        const t = byKey.get(`${emp.id}|${d}`)?.dayType;
        return t != null && t !== "WORK";
      }).length;
      if (offs < emp.weeklyOffQuota) weeksBelowQuota++;
    }

    const limit = emp.maxConsecutiveWorkDays || ctx.config.maxConsecutiveWorkDaysDefault;

    employees.push({
      employeeId: emp.id,
      empCode: emp.empCode,
      name: emp.name,
      podId: emp.podId,
      workDays,
      offDays,
      leaveDays,
      holidayDays,
      assignmentCount,
      distinctBrandProcesses: bpSet.size,
      weekendWorkDays,
      longestRun,
      maxConsecutiveLimit: limit,
      consecutiveBreached: longestRun > limit,
      preferredOffDays: preferred,
      preferredOffGranted: granted,
      preferredOffMissed: missed,
      weeklyOffQuota: emp.weeklyOffQuota,
      weeksBelowQuota,
      backfillDays,
      utilisationPct: ctx.dates.length
        ? Math.round((workDays / ctx.dates.length) * 1000) / 10
        : 0,
    });
  }

  const workDaysArr = employees.map((e) => e.workDays);
  const mean = workDaysArr.length
    ? workDaysArr.reduce((a, b) => a + b, 0) / workDaysArr.length
    : 0;
  const totalPrefSlots = employees.reduce(
    (n, e) => n + e.preferredOffGranted + e.preferredOffMissed,
    0,
  );
  const totalPrefGranted = employees.reduce((n, e) => n + e.preferredOffGranted, 0);

  return {
    month: ctx.month,
    employees,
    team: {
      meanWorkDays: Math.round(mean * 10) / 10,
      minWorkDays: workDaysArr.length ? Math.min(...workDaysArr) : 0,
      maxWorkDays: workDaysArr.length ? Math.max(...workDaysArr) : 0,
      spreadWorkDays: workDaysArr.length ? Math.max(...workDaysArr) - Math.min(...workDaysArr) : 0,
      meanWeekendDays:
        employees.length
          ? Math.round((employees.reduce((n, e) => n + e.weekendWorkDays, 0) / employees.length) * 10) / 10
          : 0,
      giniWorkDays: gini(workDaysArr),
      preferenceSatisfactionPct: totalPrefSlots
        ? Math.round((totalPrefGranted / totalPrefSlots) * 1000) / 10
        : 100,
      employeesOverConsecutiveLimit: employees.filter((e) => e.consecutiveBreached).length,
      employeesBelowOffQuota: employees.filter((e) => e.weeksBelowQuota > 0).length,
    },
  };
}

export function describePreferredDays(days: DayOfWeek[]): string {
  if (!days.length) return "No preference";
  return days.map((d) => weekdayName(d)).join(", ");
}

export type { ISODate };
