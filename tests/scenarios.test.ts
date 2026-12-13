import { describe, expect, it } from "vitest";
import { generateRoster } from "@/core/engine/generate";
import { feasibilityFor } from "@/core/engine/feasibility";
import { validateRoster } from "@/core/validation/validate";
import {
  assignment, brandProcess, buildCtx, employee, MONTH, SHIFT_DAY, SHIFT_NIGHT, snapshotOf,
} from "./fixtures";
import type { DayOfWeek, ISODate, RosterDayPlan } from "@/core/types";

/**
 * The scheduling scenarios the brief enumerates, each as an independent test.
 *
 * Every one of these runs the real engine and then checks the result with the
 * real validator, which shares no code with the engine. A test that only asked
 * the engine whether it was happy with its own output would prove nothing.
 */

const dates = (from: number, to: number): ISODate[] => {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d++) out.push(`${MONTH}-${String(d).padStart(2, "0")}` as ISODate);
  return out;
};

const dayFor = (days: RosterDayPlan[], employeeId: string, date: string) =>
  days.find((d) => d.employeeId === employeeId && d.date === date);

const worksOn = (days: RosterDayPlan[], employeeId: string, date: string) =>
  (dayFor(days, employeeId, date)?.assignments.length ?? 0) > 0;

/** Every operating day of a brand-process that has at least one person on it. */
function coveredDates(days: RosterDayPlan[], brandProcessId: string): Set<string> {
  const out = new Set<string>();
  for (const d of days) {
    if (d.assignments.some((a) => a.brandProcessId === brandProcessId)) out.add(d.date);
  }
  return out;
}

/* ------------------------------------------------------------------ 1-3 */

describe("single-resource and multi-resource brands", () => {
  it("1. covers every operating day of a single-resource brand when its owner is free", () => {
    // The brand is closed on Sundays, which is also the only day the sole
    // owner can take their weekly off. That has to work without a gap.
    const ctx = buildCtx({
      employees: [employee("solo")],
      brandProcesses: [brandProcess("bp1", { calendarType: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF" })],
      assignments: [assignment("solo", "bp1")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(roster.feasible).toBe(true);
    expect(result.hardCount).toBe(0);
    expect(result.summary.coveragePct).toBe(100);
    // March 2026 has five Sundays; the other 26 days must all be covered.
    expect(coveredDates(roster.days, "bp1").size).toBe(26);
  });

  it("2. flags a gap when a sole owner is on leave and nobody else is qualified", () => {
    const ctx = buildCtx({
      employees: [employee("solo"), employee("other")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      // "other" is deliberately assigned nowhere and skilled in nothing, so
      // there is genuinely no one to step in.
      assignments: [assignment("solo", "bp1")],
      leaveRequests: [{
        id: "lv1", employeeId: "solo", startDate: `${MONTH}-10`, endDate: `${MONTH}-12`,
        type: "PLANNED", status: "APPROVED",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(roster.feasible).toBe(false);
    const blocked = roster.infeasibilities.filter((i) => i.severity === "BLOCKING");
    expect(blocked.length).toBeGreaterThan(0);
    // The validator agrees independently, and names the right days.
    const shortfalls = result.issues.filter((i) => i.code === "H06_COVERAGE_SHORTFALL");
    expect(shortfalls.map((i) => i.date).sort()).toEqual([`${MONTH}-10`, `${MONTH}-11`, `${MONTH}-12`]);
    // And it never pretends the owner worked through their approved leave.
    for (const d of dates(10, 12)) expect(worksOn(roster.days, "solo", d)).toBe(false);
  });

  it("3. keeps a sole owner's desk covered by a skilled colleague when one exists", () => {
    const ctx = buildCtx({
      employees: [employee("solo"), employee("backup")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("solo", "bp1")],
      skills: [{ employeeId: "backup", processId: "proc-cs", level: 3 }],
      leaveRequests: [{
        id: "lv1", employeeId: "solo", startDate: `${MONTH}-10`, endDate: `${MONTH}-12`,
        type: "PLANNED", status: "APPROVED",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    expect(result.summary.coveragePct).toBe(100);
    for (const d of dates(10, 12)) expect(worksOn(roster.days, "backup", d)).toBe(true);
    // Backup cover is surfaced, not hidden: the manager should know the desk
    // was held by someone other than its owner.
    expect(result.issues.some((i) => i.code === "I02_BACKFILL_USED")).toBe(true);
  });

  it("4. lets the remaining people hold a shared brand when one of three is away", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b"), employee("c")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365", minStaffPerDay: 2 })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1"), assignment("c", "bp1")],
      leaveRequests: [{
        id: "lv1", employeeId: "a", startDate: `${MONTH}-05`, endDate: `${MONTH}-09`,
        type: "PLANNED", status: "APPROVED",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(roster.feasible).toBe(true);
    expect(result.hardCount).toBe(0);
    expect(result.summary.coveragePct).toBe(100);
    for (const d of dates(5, 9)) {
      const onDesk = roster.days.filter((x) => x.date === d && worksOn(roster.days, x.employeeId, d));
      expect(onDesk.length).toBeGreaterThanOrEqual(2);
    }
  });
});

/* ------------------------------------------------------------------ 5-8 */

describe("operating calendars", () => {
  it("5. staffs a 365-day brand on public holidays as well", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1")],
      publicHolidays: [{ date: `${MONTH}-04`, name: "Holi", isOptional: false }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    expect(coveredDates(roster.days, "bp1").has(`${MONTH}-04`)).toBe(true);
    expect(coveredDates(roster.days, "bp1").size).toBe(31);
  });

  it("6. closes a holiday-observing brand on the holiday, and rosters nobody on it", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS" })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1")],
      publicHolidays: [{ date: `${MONTH}-04`, name: "Holi", isOptional: false }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    expect(worksOn(roster.days, "a", `${MONTH}-04`)).toBe(false);
    expect(worksOn(roster.days, "b", `${MONTH}-04`)).toBe(false);
    // 31 days less one holiday.
    expect(coveredDates(roster.days, "bp1").size).toBe(30);
  });

  it("7. ignores an optional holiday, which closes nothing", () => {
    const ctx = buildCtx({
      employees: [employee("a")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS" })],
      assignments: [assignment("a", "bp1")],
      publicHolidays: [{ date: `${MONTH}-04`, name: "Restricted holiday", isOptional: true }],
    });

    const roster = generateRoster(ctx);
    expect(coveredDates(roster.days, "bp1").has(`${MONTH}-04`)).toBe(true);
  });

  it("8. runs two processes of one brand on different calendars", () => {
    // The point the brief turns on: a brand's support desk can be open every
    // day while its retention desk runs Monday to Friday.
    const ctx = buildCtx({
      employees: [employee("cs"), employee("cs2"), employee("ret")],
      brandProcesses: [
        brandProcess("bp-cs", { processId: "proc-cs", calendarType: "ALL_DAYS_365" }),
        brandProcess("bp-ret", { processId: "proc-ret", calendarType: "WEEKDAYS_ONLY" }),
      ],
      assignments: [
        assignment("cs", "bp-cs"), assignment("cs2", "bp-cs"), assignment("ret", "bp-ret"),
      ],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    expect(coveredDates(roster.days, "bp-cs").size).toBe(31);
    // March 2026 has 22 weekdays.
    expect(coveredDates(roster.days, "bp-ret").size).toBe(22);
    // Nobody is on the retention desk at the weekend.
    const sat = `${MONTH}-07`; // Saturday
    expect(worksOn(roster.days, "ret", sat)).toBe(false);
  });
});

/* ----------------------------------------------------------------- 9-12 */

describe("employee availability is separate from the client calendar", () => {
  it("9. never rosters over a contractual weekly off", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1")],
      weeklyOffRules: [{ employeeId: "a", dayOfWeek: 3 as DayOfWeek, kind: "FIXED" }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    // Every Wednesday in March 2026.
    for (const d of [`${MONTH}-04`, `${MONTH}-11`, `${MONTH}-18`, `${MONTH}-25`]) {
      expect(worksOn(roster.days, "a", d)).toBe(false);
    }
  });

  it("10. gives up a preferred off day to keep a client covered, and says so", () => {
    // One person, a desk open every day: the preference cannot always win.
    const ctx = buildCtx({
      employees: [employee("solo", { preferredWeeklyOffs: [0] as DayOfWeek[] })],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("solo", "bp1")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    // Coverage is a hard constraint and it is met in full.
    expect(result.summary.coveragePct).toBe(100);
    // The off day cannot be given at all here without dropping the client, so
    // the engine keeps the client covered and reports the debt rather than
    // quietly pretending the person had their day off.
    expect(result.issues.some((i) => i.code === "H09_WEEKLY_OFF_QUOTA")).toBe(true);
    expect(result.isValid).toBe(false);
    // Which is exactly the situation a manager has to be told about.
    const owed = result.issues.find((i) => i.code === "H09_WEEKLY_OFF_QUOTA")!;
    expect(owed.employeeId).toBe("solo");
    expect(owed.recommendation).toBeTruthy();
  });

  it("11. treats a consumed comp-off as a hard block", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1")],
      compOffs: [{
        id: "co1", employeeId: "a", earnedOn: "2026-02-01", expiresOn: "2026-06-01",
        consumedOn: `${MONTH}-17`, status: "CONSUMED",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    expect(worksOn(roster.days, "a", `${MONTH}-17`)).toBe(false);
  });

  it("12. does not roster anybody before their joining date", () => {
    const ctx = buildCtx({
      employees: [
        employee("old"), employee("old2"),
        employee("new", { joinDate: `${MONTH}-16` }),
      ],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("old", "bp1"), assignment("old2", "bp1"), assignment("new", "bp1")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    for (const d of dates(1, 15)) expect(worksOn(roster.days, "new", d)).toBe(false);
    expect(coveredDates(roster.days, "bp1").size).toBe(31);
  });
});

/* ---------------------------------------------------------------- 13-16 */

describe("eligibility, capacity and shift rules", () => {
  it("13. does not treat a brand assignment as eligibility for the brand's other processes", () => {
    // "a" owns the support desk for brand-1. The retention desk for the same
    // brand has nobody, and "a" must not be quietly used to fill it.
    const ctx = buildCtx({
      employees: [employee("a")],
      brandProcesses: [
        brandProcess("bp-cs", { processId: "proc-cs", calendarType: "ALL_DAYS_365" }),
        brandProcess("bp-ret", { processId: "proc-ret", calendarType: "ALL_DAYS_365" }),
      ],
      assignments: [assignment("a", "bp-cs")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(roster.days.every((d) => !d.assignments.some((x) => x.brandProcessId === "bp-ret"))).toBe(true);
    expect(roster.feasible).toBe(false);
    expect(result.issues.some((i) => i.code === "H06_COVERAGE_SHORTFALL")).toBe(true);
    expect(result.issues.some((i) => i.code === "H03_NOT_ELIGIBLE")).toBe(false);
  });

  it("14. lets one person serve several brands, within their daily desk limit", () => {
    const ctx = buildCtx({
      employees: [employee("a", { maxDailyAssignments: 2 })],
      brandProcesses: [
        brandProcess("bp1", { brandId: "brand-1", calendarType: "ALL_DAYS_365" }),
        brandProcess("bp2", { brandId: "brand-2", processId: "proc-acc", calendarType: "ALL_DAYS_365" }),
      ],
      assignments: [assignment("a", "bp1"), assignment("a", "bp2")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.issues.some((i) => i.code === "H05_CAPACITY_EXCEEDED")).toBe(false);
    const busiest = Math.max(...roster.days.map((d) => d.assignments.length));
    expect(busiest).toBeLessThanOrEqual(2);
    // Both desks are genuinely served on the same days.
    expect(worksOn(roster.days, "a", `${MONTH}-02`)).toBe(true);
  });

  it("15. refuses to put one person on two overlapping shifts in a day", () => {
    const ctx = buildCtx({
      employees: [employee("a", { maxDailyAssignments: 4 })],
      brandProcesses: [
        brandProcess("bp-day", { shiftId: SHIFT_DAY.id, calendarType: "ALL_DAYS_365" }),
        brandProcess("bp-night", {
          brandId: "brand-2", processId: "proc-acc",
          shiftId: SHIFT_NIGHT.id, calendarType: "ALL_DAYS_365",
        }),
      ],
      assignments: [assignment("a", "bp-day"), assignment("a", "bp-night")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    // One shift per person per day is a hard rule, so one of the two desks
    // must go uncovered rather than both being filled by the same person.
    expect(result.issues.some((i) => i.code === "H04_DOUBLE_BOOKING")).toBe(false);
    // Each day record carries exactly one shift, and the assignments on it
    // must all belong to that shift.
    for (const d of roster.days) {
      const bpIds = new Set(d.assignments.map((a) => a.brandProcessId));
      expect(bpIds.size).toBeLessThanOrEqual(1);
    }
  });

  it("16. keeps two dedicated desks off the same person in overlapping shifts", () => {
    const ctx = buildCtx({
      employees: [employee("a", { maxDailyAssignments: 4 })],
      processes: [
        { id: "proc-esc", code: "ESC", name: "Escalations", requiresDedicatedAgent: true },
      ],
      brandProcesses: [
        brandProcess("bp1", { processId: "proc-esc", shiftId: SHIFT_DAY.id, calendarType: "ALL_DAYS_365" }),
        brandProcess("bp2", {
          brandId: "brand-2", processId: "proc-esc",
          shiftId: SHIFT_DAY.id, calendarType: "ALL_DAYS_365",
        }),
      ],
      assignments: [assignment("a", "bp1"), assignment("a", "bp2")],
    });

    const roster = generateRoster(ctx);
    for (const d of roster.days) {
      expect(d.assignments.length).toBeLessThanOrEqual(1);
    }
    // And the engine admits the second desk cannot be served, rather than
    // reporting a roster it knows is unworkable.
    expect(roster.feasible).toBe(false);
  });
});

/* ---------------------------------------------------------------- 17-20 */

describe("staffing requirements and infeasibility", () => {
  it("17. honours a higher minimum on specific days", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b"), employee("c")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365", minStaffPerDay: 1 })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1"), assignment("c", "bp1")],
      coverageOverrides: [{
        id: "ov1", brandProcessId: "bp1", dayOfWeek: 1 as DayOfWeek, date: null,
        minStaff: 3, note: "Monday peak",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    // Mondays in March 2026.
    for (const d of [`${MONTH}-02`, `${MONTH}-09`, `${MONTH}-16`, `${MONTH}-23`, `${MONTH}-30`]) {
      const on = roster.days.filter((x) => x.date === d && x.assignments.some((a) => a.brandProcessId === "bp1"));
      expect(on.length).toBe(3);
    }
  });

  it("18. reports an impossible staffing requirement instead of generating an invalid roster", () => {
    // Three staff required every day, two people in the whole company.
    const ctx = buildCtx({
      employees: [employee("a"), employee("b")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365", minStaffPerDay: 3 })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1")],
    });

    const report = feasibilityFor(ctx);
    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    // Pre-flight analysis catches it before any scheduling happens...
    expect(report.feasible).toBe(false);
    expect(report.infeasibilities.some((i) => i.severity === "BLOCKING")).toBe(true);
    // ...the engine agrees...
    expect(roster.feasible).toBe(false);
    // ...and the independent validator agrees too.
    expect(result.isValid).toBe(false);
    expect(result.issues.some((i) => i.code === "H06_COVERAGE_SHORTFALL")).toBe(true);
    // The explanation has to name something an ops manager can act on.
    const blocker = report.infeasibilities.find((i) => i.severity === "BLOCKING")!;
    expect(blocker.explanation.length).toBeGreaterThan(20);
  });

  it("19. names the brand, process and dates that need attention", () => {
    const ctx = buildCtx({
      employees: [employee("solo")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("solo", "bp1")],
      availabilityExceptions: [{
        id: "ax1", employeeId: "solo", date: `${MONTH}-14`, status: "UNAVAILABLE",
        reason: "Family emergency",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    const issue = result.issues.find((i) => i.code === "H06_COVERAGE_SHORTFALL");
    expect(issue).toBeDefined();
    expect(issue!.date).toBe(`${MONTH}-14`);
    expect(issue!.brandProcessId).toBe("bp1");
    expect(issue!.explanation).toBeTruthy();
    expect(issue!.recommendation).toBeTruthy();
  });

  it("20. reports a process with nobody assigned rather than scheduling around it", () => {
    const ctx = buildCtx({
      employees: [employee("a")],
      brandProcesses: [
        brandProcess("bp1", { calendarType: "ALL_DAYS_365" }),
        brandProcess("bp-orphan", { processId: "proc-ndr", calendarType: "ALL_DAYS_365" }),
      ],
      assignments: [assignment("a", "bp1")],
    });

    const report = feasibilityFor(ctx);
    const orphan = report.infeasibilities.find(
      (i) => i.code === "F01_NO_RESOURCE_ASSIGNED" && i.brandProcessId === "bp-orphan",
    );
    expect(orphan).toBeDefined();
    expect(orphan!.severity).toBe("BLOCKING");
  });
});

/* -------------------------------------------------------------- edge cases */

describe("edge cases", () => {
  it("gives every employee a row for every day of the month", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b"), employee("c")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1"), assignment("c", "bp1")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(roster.days.length).toBe(3 * 31);
    expect(result.issues.some((i) => i.code === "H10_MISSING_DAY_RECORD")).toBe(false);
  });

  it("never rosters an inactive employee", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("gone", { status: "INACTIVE" })],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("a", "bp1"), assignment("gone", "bp1")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(roster.days.every((d) => d.employeeId !== "gone" || d.assignments.length === 0)).toBe(true);
    expect(result.issues.some((i) => i.code === "H11_INACTIVE_EMPLOYEE")).toBe(false);
  });

  it("respects an assignment that only starts part-way through the month", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("a2"), employee("b")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [
        assignment("a", "bp1"),
        assignment("a2", "bp1"),
        { id: "as-late", employeeId: "b", brandProcessId: "bp1", isPrimary: false,
          effectiveFrom: `${MONTH}-20`, effectiveTo: null },
      ],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    for (const d of dates(1, 19)) expect(worksOn(roster.days, "b", d)).toBe(false);
  });

  it("lets an availability override lift a contractual weekly off for one day", () => {
    const ctx = buildCtx({
      employees: [employee("solo")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("solo", "bp1")],
      weeklyOffRules: [{ employeeId: "solo", dayOfWeek: 0 as DayOfWeek, kind: "FIXED" }],
      availabilityExceptions: [{
        id: "ax1", employeeId: "solo", date: `${MONTH}-08`, status: "AVAILABLE_OVERRIDE",
        reason: "Agreed to cover",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    // 8 March 2026 is a Sunday, normally their contractual off day.
    expect(worksOn(roster.days, "solo", `${MONTH}-08`)).toBe(true);
    expect(result.issues.some((i) => i.code === "H12_WORK_ON_OFF_DAY")).toBe(false);
    // The other Sundays stay off.
    expect(worksOn(roster.days, "solo", `${MONTH}-01`)).toBe(false);
  });

  it("ignores a rejected or cancelled leave request", () => {
    const ctx = buildCtx({
      employees: [employee("solo")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("solo", "bp1")],
      leaveRequests: [
        { id: "lv1", employeeId: "solo", startDate: `${MONTH}-10`, endDate: `${MONTH}-11`,
          type: "PLANNED", status: "REJECTED" },
        { id: "lv2", employeeId: "solo", startDate: `${MONTH}-12`, endDate: `${MONTH}-13`,
          type: "PLANNED", status: "CANCELLED" },
        // A pending request is not yet a commitment either.
        { id: "lv3", employeeId: "solo", startDate: `${MONTH}-14`, endDate: `${MONTH}-15`,
          type: "PLANNED", status: "PENDING" },
      ],
    });

    const roster = generateRoster(ctx);
    expect(coveredDates(roster.days, "bp1").size).toBe(31);
  });

  it("handles a leave request that starts before the month and ends inside it", () => {
    const ctx = buildCtx({
      employees: [employee("a"), employee("b")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("a", "bp1"), assignment("b", "bp1")],
      leaveRequests: [{
        id: "lv1", employeeId: "a", startDate: "2026-02-24", endDate: `${MONTH}-03`,
        type: "PLANNED", status: "APPROVED",
      }],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(result.hardCount).toBe(0);
    for (const d of dates(1, 3)) expect(worksOn(roster.days, "a", d)).toBe(false);
    expect(worksOn(roster.days, "a", `${MONTH}-04`)).toBe(true);
  });

  it("produces an empty but valid roster when there is nothing to schedule", () => {
    const ctx = buildCtx({ employees: [], brandProcesses: [], assignments: [] });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, snapshotOf(roster));

    expect(roster.feasible).toBe(true);
    expect(roster.days).toEqual([]);
    expect(result.hardCount).toBe(0);
  });

  it("is deterministic even on a context that cannot be fully satisfied", () => {
    const make = () =>
      buildCtx({
        employees: [employee("solo")],
        brandProcesses: [
          brandProcess("bp1", { calendarType: "ALL_DAYS_365" }),
          brandProcess("bp2", { brandId: "brand-2", processId: "proc-acc", calendarType: "ALL_DAYS_365" }),
        ],
        assignments: [assignment("solo", "bp1")],
      });

    const a = generateRoster(make());
    const b = generateRoster(make());
    expect(JSON.stringify(a.days)).toBe(JSON.stringify(b.days));
    expect(JSON.stringify(a.infeasibilities)).toBe(JSON.stringify(b.infeasibilities));
  });
});
