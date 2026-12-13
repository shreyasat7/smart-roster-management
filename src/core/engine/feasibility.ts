/**
 * Pre-generation feasibility analysis.
 *
 * This runs *before* any roster is built. The point is to detect the cases
 * where no valid roster can exist, so the product can say exactly what is
 * wrong instead of emitting a plausible-looking but invalid schedule.
 *
 * Two classes of problem are detected here:
 *
 *   STRUCTURAL   Independent of any scheduling choice. Example: a brand-process
 *                needs 2 people on 14 March but only 1 person is assigned to it
 *                at all, or every assigned person is on approved leave. No
 *                assignment of weekly offs can fix this.
 *
 *   STRUCTURAL-TENSION  Satisfiable only by breaking a different rule. Example:
 *                a 365-day brand-process with exactly one assigned employee
 *                implies that person can never take their statutory weekly off.
 *                The engine must choose which rule yields, so it surfaces the
 *                tension and the configured resolution.
 */

import {
  buildAvailabilityIndex,
  describeBlockReason,
  type AvailabilityIndex,
} from "../availability";
import { formatDateLong, isoWeekKey } from "../calendar";
import {
  assignedEmployees,
  backupCandidates,
  buildEligibilityIndex,
  type EligibilityIndex,
} from "../eligibility";
import {
  buildDemand,
  buildHolidayIndex,
  isOperatingDay,
  type DemandCell,
  type HolidayIndex,
} from "../operatingCalendar";
import type {
  Brand,
  BrandProcess,
  Employee,
  Infeasibility,
  ISODate,
  Process,
  SchedulingContext,
} from "../types";

export interface FeasibilityReport {
  feasible: boolean;
  infeasibilities: Infeasibility[];
  /** Cells that cannot be staffed no matter what. */
  impossibleCells: DemandCell[];
  /** Employees who cannot receive their weekly-off quota without a gap. */
  weeklyOffTensions: {
    employeeId: string;
    brandProcessId: string;
    weekKeys: string[];
  }[];
}

export interface FeasibilityInputs {
  ctx: SchedulingContext;
  demand: DemandCell[];
  holidays: HolidayIndex;
  availability: AvailabilityIndex;
  eligibility: EligibilityIndex;
}

function label(
  bp: BrandProcess,
  brands: Map<string, Brand>,
  processes: Map<string, Process>,
): string {
  const b = brands.get(bp.brandId);
  const p = processes.get(bp.processId);
  return `${b?.name ?? bp.brandId} / ${p?.name ?? bp.processId}`;
}

export function analyseFeasibility(input: FeasibilityInputs): FeasibilityReport {
  const { ctx, demand, holidays, availability, eligibility } = input;
  const brands = new Map(ctx.brands.map((b) => [b.id, b]));
  const processes = new Map(ctx.processes.map((p) => [p.id, p]));
  const employees = new Map(ctx.employees.map((e) => [e.id, e]));
  const bpById = new Map(ctx.brandProcesses.map((bp) => [bp.id, bp]));

  const infeasibilities: Infeasibility[] = [];
  const impossibleCells: DemandCell[] = [];

  // ---------------------------------------------------------------------
  // 1. Brand-processes with nobody assigned at all.
  // ---------------------------------------------------------------------
  const unstaffed = ctx.brandProcesses
    .filter((bp) => bp.active)
    .filter((bp) => assignedEmployees(eligibility, bp.id).length === 0)
    .filter((bp) => ctx.dates.some((d) => isOperatingDay(bp, d, holidays)));

  for (const bp of unstaffed) {
    const operatingDates = ctx.dates.filter((d) => isOperatingDay(bp, d, holidays));
    const backups = backupCandidates(eligibility, bp);
    infeasibilities.push({
      code: "F01_NO_RESOURCE_ASSIGNED",
      severity: "BLOCKING",
      date: null,
      brandProcessId: bp.id,
      employeeId: null,
      title: `${label(bp, brands, processes)} has no assigned employee`,
      explanation:
        `This process is scheduled to operate on ${operatingDates.length} day(s) this month, ` +
        `but no employee holds an active assignment to it. Coverage is impossible until ` +
        `somebody is assigned.`,
      suggestions: backups.length
        ? [
            `Assign one of the ${backups.length} employee(s) who already hold the ` +
              `${processes.get(bp.processId)?.name ?? "required"} skill: ` +
              backups
                .slice(0, 5)
                .map((id) => employees.get(id)?.name ?? id)
                .join(", "),
            "Alternatively mark the brand-process inactive if the client has offboarded.",
          ]
        : [
            `Nobody currently holds the ${processes.get(bp.processId)?.name ?? "required"} skill. ` +
              "Train an employee or hire for this process.",
            "Alternatively mark the brand-process inactive if the client has offboarded.",
          ],
      context: { operatingDays: operatingDates.length, backupCandidates: backups.length },
    });
    for (const d of operatingDates) {
      impossibleCells.push({ brandProcessId: bp.id, date: d, required: 1 });
    }
  }

  // ---------------------------------------------------------------------
  // 2. Cells where the available pool is smaller than the requirement.
  //    This is the headline check: it is evaluated per date, counting only
  //    employees who are not hard-blocked.
  // ---------------------------------------------------------------------
  const unstaffedIds = new Set(unstaffed.map((b) => b.id));

  for (const cell of demand) {
    if (unstaffedIds.has(cell.brandProcessId)) continue;
    const bp = bpById.get(cell.brandProcessId);
    if (!bp) continue;

    const pool = assignedEmployees(eligibility, bp.id);
    const blocked: { employeeId: string; reason: string }[] = [];
    const available: string[] = [];

    for (const empId of pool) {
      const block = availability.byEmployee.get(empId)?.hardBlocks.get(cell.date);
      if (block) {
        blocked.push({ employeeId: empId, reason: describeBlockReason(block.reason) });
      } else {
        available.push(empId);
      }
    }

    if (available.length >= cell.required) continue;

    // Could a skill-pool backup rescue it?
    const backups = backupCandidates(eligibility, bp).filter(
      (id) => !availability.byEmployee.get(id)?.hardBlocks.has(cell.date),
    );
    const rescuable = ctx.config.allowSkillPoolBackfill && available.length + backups.length >= cell.required;

    if (!rescuable) impossibleCells.push(cell);

    // A shortfall that a trained backup can cover is not an infeasibility - the
    // repair phase will staff it, and whatever it fails to staff is reported
    // after generation as F05 with the real, post-scheduling numbers. Emitting
    // it here too produced dozens of entries for cells that end up covered.
    if (rescuable) continue;

    const shortfall = cell.required - available.length;
    infeasibilities.push({
      // Only unrescuable cells reach here, so this is always a hard blocker.
      code: "F03_COVERAGE_IMPOSSIBLE",
      severity: "BLOCKING",
      date: cell.date,
      brandProcessId: bp.id,
      employeeId: null,
      title:
        `${label(bp, brands, processes)} is short ${shortfall} ` +
        `${shortfall === 1 ? "person" : "people"} on ${formatDateLong(cell.date)}`,
      explanation:
        `${formatDateLong(cell.date)} is an operating day for this process and it requires ` +
        `${cell.required} ${cell.required === 1 ? "person" : "people"}. Of the ${pool.length} ` +
        `assigned employee(s), ${available.length} ${available.length === 1 ? "is" : "are"} ` +
        `available. ` +
        (blocked.length
          ? `Unavailable: ${blocked
              .map((b) => `${employees.get(b.employeeId)?.name ?? b.employeeId} (${b.reason})`)
              .join("; ")}.`
          : "") +
        ` No trained backup is available either, so this gap cannot be closed by ` +
        `scheduling alone.`,
      suggestions: buildSuggestions({
        rescuable,
        backups,
        employees,
        blocked,
        date: cell.date,
        bpLabel: label(bp, brands, processes),
      }),
      context: {
        required: cell.required,
        available: available.length,
        assignedPool: pool.length,
        blocked,
        backupCandidates: backups.length,
      },
    });
  }

  // ---------------------------------------------------------------------
  // 3. Weekly-off tension for sole owners of a continuously-operating process.
  //    If one person is the only resource for a process that runs every day of
  //    a week, they cannot take an off in that week without creating a gap.
  // ---------------------------------------------------------------------
  const weeklyOffTensions: FeasibilityReport["weeklyOffTensions"] = [];

  for (const bp of ctx.brandProcesses) {
    if (!bp.active) continue;
    const pool = assignedEmployees(eligibility, bp.id);
    if (pool.length !== 1) continue;
    const empId = pool[0];
    const emp = employees.get(empId);
    if (!emp) continue;
    if (emp.weeklyOffQuota <= 0) continue;

    const byWeek = new Map<string, ISODate[]>();
    for (const d of ctx.dates) {
      if (!isOperatingDay(bp, d, holidays)) continue;
      const wk = isoWeekKey(d);
      byWeek.set(wk, [...(byWeek.get(wk) ?? []), d]);
    }

    const tightWeeks: string[] = [];
    for (const [wk, opDates] of [...byWeek.entries()].sort()) {
      const datesInWeekInMonth = ctx.dates.filter((d) => isoWeekKey(d) === wk);
      // Only meaningful for weeks fully inside the month, otherwise the
      // adjacent month carries the off day.
      if (datesInWeekInMonth.length < 7) continue;
      const slack = datesInWeekInMonth.length - opDates.length;
      if (slack < emp.weeklyOffQuota) tightWeeks.push(wk);
    }

    if (!tightWeeks.length) continue;

    const backups = backupCandidates(eligibility, bp);
    weeklyOffTensions.push({ employeeId: empId, brandProcessId: bp.id, weekKeys: tightWeeks });

    infeasibilities.push({
      code: "F04_SOLE_OWNER_WEEKLY_OFF_TENSION",
      severity: "WARNING",
      date: null,
      brandProcessId: bp.id,
      employeeId: empId,
      title: `${emp.name} is the only resource for ${label(bp, brands, processes)}`,
      explanation:
        `${label(bp, brands, processes)} operates on every day of ${tightWeeks.length} ` +
        `full week(s) this month and ${emp.name} is the only employee assigned to it. ` +
        `Giving ${emp.name} the statutory ${emp.weeklyOffQuota} off day per week necessarily ` +
        `leaves the process uncovered on that day. ` +
        (ctx.config.allowSkillPoolBackfill && backups.length
          ? `The engine will cover the off day with a trained backup and flag it as a deviation.`
          : `With skill-pool backfill disabled there is no way to satisfy both rules.`),
      suggestions: [
        backups.length
          ? `Approve backup cover from: ${backups
              .slice(0, 4)
              .map((id) => employees.get(id)?.name ?? id)
              .join(", ")}.`
          : `Train a second employee on ${processes.get(bp.processId)?.name ?? "this process"} to remove the single point of failure.`,
        `Alternatively negotiate a reduced calendar with the client (currently ${bp.calendarType}).`,
        `Alternatively assign a second employee to ${label(bp, brands, processes)}.`,
      ],
      context: { tightWeeks, weeklyOffQuota: emp.weeklyOffQuota, backupCandidates: backups.length },
    });
  }

  return {
    feasible: impossibleCells.length === 0,
    infeasibilities,
    impossibleCells,
    weeklyOffTensions,
  };
}

function buildSuggestions(args: {
  rescuable: boolean;
  backups: string[];
  employees: Map<string, Employee>;
  blocked: { employeeId: string; reason: string }[];
  date: ISODate;
  bpLabel: string;
}): string[] {
  const { rescuable, backups, employees, blocked, date, bpLabel } = args;
  const out: string[] = [];
  if (rescuable && backups.length) {
    out.push(
      `Approve backup cover on ${date} from: ${backups
        .slice(0, 4)
        .map((id) => employees.get(id)?.name ?? id)
        .join(", ")}.`,
    );
  }
  const leaveBlocked = blocked.filter((b) => b.reason.includes("leave"));
  if (leaveBlocked.length) {
    out.push(
      `Reschedule the approved leave of ${leaveBlocked
        .map((b) => employees.get(b.employeeId)?.name ?? b.employeeId)
        .join(", ")} away from ${date}.`,
    );
  }
  out.push(`Assign an additional employee to ${bpLabel} so it is no longer this fragile.`);
  out.push(`Or agree a reduced coverage requirement with the client for ${date}.`);
  return out;
}

/**
 * Pre-flight feasibility for a month, building its own indexes.
 *
 * The generator already runs this internally, but an ops manager wants to ask
 * "can next month even be staffed?" before committing to a draft - typically
 * after approving a block of leave. Same analysis, no roster written.
 */
export function feasibilityFor(ctx: SchedulingContext): FeasibilityReport {
  const holidays = buildHolidayIndex(ctx.publicHolidays);
  const availability = buildAvailabilityIndex(
    ctx.employees,
    ctx.dates,
    ctx.weeklyOffRules,
    ctx.leaveRequests,
    ctx.compOffs,
    ctx.availabilityExceptions,
  );
  const eligibility = buildEligibilityIndex(
    ctx.assignments,
    ctx.skills,
    ctx.brandProcesses,
    ctx.dates[0],
    ctx.dates[ctx.dates.length - 1],
  );
  const demand = buildDemand(ctx.brandProcesses, ctx.dates, holidays, ctx.coverageOverrides);
  return analyseFeasibility({ ctx, demand, holidays, availability, eligibility });
}
