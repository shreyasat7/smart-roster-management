/**
 * The validation layer.
 *
 * Deliberately independent of the generator. It receives a roster snapshot -
 * from the engine, from a manual edit, from the database, or hand-written in a
 * test - and re-derives every requirement from first principles before judging
 * it. It shares no state, no indexes and no intermediate results with
 * `generateRoster`, which is the whole point: a bug in the generator cannot
 * hide itself from the validator, because the validator never asks the
 * generator anything.
 *
 * The API enforces that a roster can only move to PUBLISHED when its most
 * recent run has `isValid === true`.
 */

import {
  buildAvailabilityIndex,
  describeBlockReason,
  type AvailabilityIndex,
} from "../availability";
import { dayOfWeek, formatDateLong, isoWeekKey, weekdayName } from "../calendar";
import { buildEligibilityIndex, type EligibilityIndex } from "../eligibility";
import {
  buildDemand,
  buildHolidayIndex,
  isOperatingDay,
  requiredStaff,
  shiftsOverlap,
  type HolidayIndex,
} from "../operatingCalendar";
import type {
  Brand,
  BrandProcess,
  DayOfWeek,
  Employee,
  ISODate,
  Process,
  RosterDayPlan,
  RosterSnapshot,
  SchedulingContext,
  ValidationIssue,
  ValidationResult,
} from "../types";
import { HARD_CODES, INFO_CODES, SOFT_CODES } from "./codes";

const WEEK_QUOTA_MIN_DAYS = 4;

interface Ctx {
  ctx: SchedulingContext;
  snapshot: RosterSnapshot;
  holidays: HolidayIndex;
  availability: AvailabilityIndex;
  eligibility: EligibilityIndex;
  empById: Map<string, Employee>;
  bpById: Map<string, BrandProcess>;
  brandById: Map<string, Brand>;
  processById: Map<string, Process>;
  shiftById: Map<string, { id: string; code: string; name: string; startMinute: number; endMinute: number; crossesMidnight: boolean }>;
  dayByKey: Map<string, RosterDayPlan>;
  /** `${brandProcessId}|${date}` -> covering employeeIds */
  coverage: Map<string, string[]>;
  issues: ValidationIssue[];
}

export function validateRoster(
  ctx: SchedulingContext,
  snapshot: RosterSnapshot,
): ValidationResult {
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

  const dayByKey = new Map<string, RosterDayPlan>();
  const coverage = new Map<string, string[]>();
  for (const d of snapshot.days) {
    dayByKey.set(`${d.employeeId}|${d.date}`, d);
    if (d.dayType !== "WORK") continue;
    for (const a of d.assignments) {
      const key = `${a.brandProcessId}|${d.date}`;
      coverage.set(key, [...(coverage.get(key) ?? []), d.employeeId]);
    }
  }

  const c: Ctx = {
    ctx,
    snapshot,
    holidays,
    availability,
    eligibility,
    empById: new Map(ctx.employees.map((e) => [e.id, e])),
    bpById: new Map(ctx.brandProcesses.map((b) => [b.id, b])),
    brandById: new Map(ctx.brands.map((b) => [b.id, b])),
    processById: new Map(ctx.processes.map((p) => [p.id, p])),
    shiftById: new Map(ctx.shifts.map((s) => [s.id, s])),
    dayByKey,
    coverage,
    issues: [],
  };

  checkDayCompleteness(c);
  checkEmployeeDayRules(c);
  checkCoverage(c);
  checkWeeklyOffQuota(c);
  checkSoftPreferences(c);
  checkWorkloadBalance(c);
  checkConsecutiveDays(c);
  checkWeekendBalance(c);
  checkRisks(c);

  const demand = buildDemand(ctx.brandProcesses, ctx.dates, holidays, ctx.coverageOverrides);
  const satisfied = demand.filter((cell) => {
    const got = (coverage.get(`${cell.brandProcessId}|${cell.date}`) ?? []).length;
    return got >= cell.required;
  }).length;

  const byCode: Record<string, number> = {};
  for (const i of c.issues) byCode[i.code] = (byCode[i.code] ?? 0) + 1;

  const hardCount = c.issues.filter((i) => i.severity === "HARD").length;
  const softCount = c.issues.filter((i) => i.severity === "SOFT").length;
  const infoCount = c.issues.filter((i) => i.severity === "INFO").length;

  // Stable ordering so the Conflict Centre never reshuffles between loads.
  const rank = { HARD: 0, SOFT: 1, INFO: 2 } as const;
  c.issues.sort(
    (a, b) =>
      rank[a.severity] - rank[b.severity] ||
      a.code.localeCompare(b.code) ||
      (a.date ?? "").localeCompare(b.date ?? "") ||
      (a.employeeId ?? "").localeCompare(b.employeeId ?? ""),
  );

  return {
    isValid: hardCount === 0,
    hardCount,
    softCount,
    infoCount,
    issues: c.issues,
    summary: {
      byCode,
      coveragePct: demand.length ? Math.round((satisfied / demand.length) * 1000) / 10 : 100,
      demandCells: demand.length,
      satisfiedCells: satisfied,
      checkedDays: ctx.dates.length,
      checkedEmployees: ctx.employees.length,
    },
  };
}

// ---------------------------------------------------------------------------

function nameOf(c: Ctx, employeeId: string): string {
  return c.empById.get(employeeId)?.name ?? employeeId;
}

function bpLabel(c: Ctx, brandProcessId: string): string {
  const bp = c.bpById.get(brandProcessId);
  if (!bp) return brandProcessId;
  return `${c.brandById.get(bp.brandId)?.name ?? "?"} / ${
    c.processById.get(bp.processId)?.name ?? "?"
  }`;
}

function push(c: Ctx, issue: ValidationIssue) {
  c.issues.push(issue);
}

// --------------------------------------------------------------- completeness

function checkDayCompleteness(c: Ctx) {
  for (const emp of c.ctx.employees) {
    if (emp.status !== "ACTIVE") continue;
    for (const date of c.ctx.dates) {
      if (c.dayByKey.has(`${emp.id}|${date}`)) continue;
      push(c, {
        severity: "HARD",
        code: HARD_CODES.H10_MISSING_DAY_RECORD,
        title: `No roster entry for ${emp.name} on ${formatDateLong(date)}`,
        explanation:
          `Every active employee needs a disposition for every day of the month so that the ` +
          `roster is unambiguous. ${emp.name} has no entry for this date.`,
        recommendation: "Regenerate the roster, or set the day explicitly in the roster grid.",
        date,
        employeeId: emp.id,
        brandProcessId: null,
        context: {},
      });
    }
  }
}

// ------------------------------------------------------- per employee-day

function checkEmployeeDayRules(c: Ctx) {
  for (const day of c.snapshot.days) {
    const emp = c.empById.get(day.employeeId);
    if (!emp) continue;

    const block = c.availability.byEmployee.get(emp.id)?.hardBlocks.get(day.date);

    // --- H12: no assignments on a non-working day
    if (day.dayType !== "WORK" && day.assignments.length > 0) {
      push(c, {
        severity: "HARD",
        code: HARD_CODES.H12_WORK_ON_OFF_DAY,
        title: `${emp.name} has work assigned on a ${day.dayType.toLowerCase().replace("_", " ")} day`,
        explanation:
          `${formatDateLong(day.date)} is recorded as ${day.dayType.replace("_", " ").toLowerCase()} ` +
          `for ${emp.name}, yet ${day.assignments.length} process assignment(s) are attached to it.`,
        recommendation: "Either mark the day as working or remove the assignments.",
        date: day.date,
        employeeId: emp.id,
        brandProcessId: day.assignments[0]?.brandProcessId ?? null,
        context: { dayType: day.dayType, assignments: day.assignments.length },
      });
    }

    if (day.dayType !== "WORK") continue;

    // --- H11: inactive employee working
    if (emp.status !== "ACTIVE") {
      push(c, {
        severity: "HARD",
        code: HARD_CODES.H11_INACTIVE_EMPLOYEE,
        title: `${emp.name} is inactive but rostered to work`,
        explanation: `${emp.name}'s employee record is ${emp.status}, so they must not appear as working on ${formatDateLong(day.date)}.`,
        recommendation: "Reactivate the employee record or remove them from the roster.",
        date: day.date,
        employeeId: emp.id,
        brandProcessId: null,
        context: { status: emp.status },
      });
    }

    // --- H01 / H02: working through a hard block
    if (block) {
      const isLeave = block.reason === "APPROVED_LEAVE" || block.reason === "COMP_OFF";
      push(c, {
        severity: "HARD",
        code: isLeave ? HARD_CODES.H01_LEAVE_CONFLICT : HARD_CODES.H02_UNAVAILABLE,
        title: `${emp.name} is rostered to work on ${formatDateLong(day.date)} despite ${describeBlockReason(block.reason)}`,
        explanation:
          `${emp.name} cannot work on ${formatDateLong(day.date)} because of ${describeBlockReason(
            block.reason,
          )}${block.detail ? ` (${block.detail})` : ""}. The roster nevertheless shows them working` +
          (day.assignments.length
            ? ` on ${day.assignments.map((a) => bpLabel(c, a.brandProcessId)).join(", ")}.`
            : "."),
        recommendation: isLeave
          ? "Cancel or move the approved leave, or find backup cover for the affected processes."
          : "Remove the work assignment, or clear the unavailability if it no longer applies.",
        date: day.date,
        employeeId: emp.id,
        brandProcessId: day.assignments[0]?.brandProcessId ?? null,
        context: { reason: block.reason, detail: block.detail },
      });
    }

    // --- H05: daily capacity
    if (day.assignments.length > emp.maxDailyAssignments) {
      push(c, {
        severity: "HARD",
        code: HARD_CODES.H05_CAPACITY_EXCEEDED,
        title: `${emp.name} is over daily capacity on ${formatDateLong(day.date)}`,
        explanation:
          `${emp.name} is assigned ${day.assignments.length} brand-processes but their configured ` +
          `daily capacity is ${emp.maxDailyAssignments}. Overloading one person is how coverage ` +
          `quietly degrades.`,
        recommendation: `Move ${
          day.assignments.length - emp.maxDailyAssignments
        } assignment(s) to another eligible employee, or raise this employee's capacity if the work genuinely fits.`,
        date: day.date,
        employeeId: emp.id,
        brandProcessId: null,
        context: { assigned: day.assignments.length, capacity: emp.maxDailyAssignments },
      });
    }

    // --- per assignment checks
    for (const a of day.assignments) {
      const bp = c.bpById.get(a.brandProcessId);
      if (!bp) continue;

      // --- H03: eligibility. Backfill is allowed only when the employee at
      //     least holds the generic process skill.
      const assigned = (c.eligibility.assignedTo.get(bp.id) ?? []).includes(emp.id);
      const skilled = (c.eligibility.skilledIn.get(bp.processId) ?? []).includes(emp.id);
      if (!assigned && !skilled) {
        push(c, {
          severity: "HARD",
          code: HARD_CODES.H03_NOT_ELIGIBLE,
          title: `${emp.name} is not eligible for ${bpLabel(c, bp.id)}`,
          explanation:
            `${emp.name} has neither a standing assignment to ${bpLabel(c, bp.id)} nor the ` +
            `${c.processById.get(bp.processId)?.name ?? "required"} skill, so they cannot run this ` +
            `process on ${formatDateLong(day.date)}. Note that being assigned to the brand is not ` +
            `sufficient - eligibility is configured per process.`,
          recommendation: `Create an assignment for ${emp.name} on ${bpLabel(c, bp.id)}, add the process skill, or give the work to an eligible employee.`,
          date: day.date,
          employeeId: emp.id,
          brandProcessId: bp.id,
          context: { assigned, skilled },
        });
      }

      // --- H07: calendar closed
      if (!isOperatingDay(bp, day.date, c.holidays)) {
        const holiday = c.holidays.byDate.get(day.date);
        push(c, {
          severity: "HARD",
          code: HARD_CODES.H07_NON_OPERATING_DAY,
          title: `${bpLabel(c, bp.id)} is not operating on ${formatDateLong(day.date)}`,
          explanation:
            `${bpLabel(c, bp.id)} runs on the "${bp.calendarType}" calendar, which is closed on ` +
            `${weekdayName(dayOfWeek(day.date))}${holiday ? ` / ${holiday.name}` : ""}. ` +
            `${emp.name} is nevertheless assigned to it, which consumes capacity another client needs.`,
          recommendation: "Remove this assignment, or change the brand-process operating calendar if the client has extended their hours.",
          date: day.date,
          employeeId: emp.id,
          brandProcessId: bp.id,
          context: { calendarType: bp.calendarType },
        });
      }

      // --- H08: shift window
      if (day.shiftId && day.shiftId !== bp.shiftId) {
        const empShift = c.shiftById.get(day.shiftId);
        const bpShift = c.shiftById.get(bp.shiftId);
        if (empShift && bpShift && !shiftsOverlap(empShift, bpShift)) {
          push(c, {
            severity: "HARD",
            code: HARD_CODES.H08_SHIFT_MISMATCH,
            title: `${emp.name}'s shift does not cover ${bpLabel(c, bp.id)}`,
            explanation:
              `${emp.name} is rostered on the ${empShift.name} shift on ${formatDateLong(day.date)}, ` +
              `but ${bpLabel(c, bp.id)} requires cover during the ${bpShift.name} window. The two do not overlap.`,
            recommendation: `Move ${emp.name} to the ${bpShift.name} shift on this date, or reassign the process to someone already on that shift.`,
            date: day.date,
            employeeId: emp.id,
            brandProcessId: bp.id,
            context: { employeeShift: empShift.code, requiredShift: bpShift.code },
          });
        }
      }
    }

    // --- H04: double booking across dedicated processes
    const dedicated = day.assignments
      .map((a) => c.bpById.get(a.brandProcessId))
      .filter((bp): bp is BrandProcess => bp != null)
      .filter(
        (bp) =>
          bp.requiresDedicatedAgent ??
          c.processById.get(bp.processId)?.requiresDedicatedAgent ??
          false,
      );

    for (let i = 0; i < dedicated.length; i++) {
      for (let j = i + 1; j < dedicated.length; j++) {
        const sa = c.shiftById.get(dedicated[i].shiftId);
        const sb = c.shiftById.get(dedicated[j].shiftId);
        if (!sa || !sb || !shiftsOverlap(sa, sb)) continue;
        push(c, {
          severity: "HARD",
          code: HARD_CODES.H04_DOUBLE_BOOKING,
          title: `${emp.name} is double booked on ${formatDateLong(day.date)}`,
          explanation:
            `${bpLabel(c, dedicated[i].id)} and ${bpLabel(c, dedicated[j].id)} both require an ` +
            `agent's undivided attention and their shift windows overlap (${sa.name} / ${sb.name}). ` +
            `One person cannot do both.`,
          recommendation: `Reassign one of the two processes on ${day.date} to another eligible employee.`,
          date: day.date,
          employeeId: emp.id,
          brandProcessId: dedicated[j].id,
          context: { a: dedicated[i].id, b: dedicated[j].id },
        });
      }
    }
  }
}

// ------------------------------------------------------------------ coverage

function checkCoverage(c: Ctx) {
  for (const bp of [...c.ctx.brandProcesses].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const date of c.ctx.dates) {
      if (!isOperatingDay(bp, date, c.holidays)) continue;
      const required = requiredStaff(bp, date, c.ctx.coverageOverrides);
      if (required <= 0) continue;
      const covering = c.coverage.get(`${bp.id}|${date}`) ?? [];
      if (covering.length >= required) continue;

      const pool = c.eligibility.assignedTo.get(bp.id) ?? [];
      const whyNot = pool
        .filter((id) => !covering.includes(id))
        .map((id) => {
          const block = c.availability.byEmployee.get(id)?.hardBlocks.get(date);
          const day = c.dayByKey.get(`${id}|${date}`);
          const reason = block
            ? describeBlockReason(block.reason)
            : day && day.dayType !== "WORK"
              ? `rostered ${day.dayType.replace("_", " ").toLowerCase()}`
              : "working, but assigned elsewhere";
          return `${nameOf(c, id)} (${reason})`;
        });

      push(c, {
        severity: "HARD",
        code: HARD_CODES.H06_COVERAGE_SHORTFALL,
        title: `${bpLabel(c, bp.id)} has ${covering.length} of ${required} required staff on ${formatDateLong(date)}`,
        explanation:
          `${formatDateLong(date)} is an operating day for ${bpLabel(c, bp.id)} under the ` +
          `"${bp.calendarType}" calendar, requiring ${required} ` +
          `${required === 1 ? "person" : "people"}. Only ${covering.length} ` +
          `${covering.length === 1 ? "is" : "are"} rostered` +
          (covering.length ? ` (${covering.map((id) => nameOf(c, id)).join(", ")})` : "") +
          `. ` +
          (whyNot.length ? `The rest of the assigned team: ${whyNot.join("; ")}.` : "Nobody else is assigned to this process."),
        recommendation:
          pool.length <= 1
            ? `This process depends on a single employee. Assign a second resource, or approve trained backup cover for ${date}.`
            : `Move a weekly off, reschedule a leave, or approve trained backup cover for ${date}.`,
        date,
        employeeId: null,
        brandProcessId: bp.id,
        context: { required, covered: covering.length, poolSize: pool.length, covering, whyNot },
      });
    }
  }
}

// ------------------------------------------------------------ weekly off quota

function checkWeeklyOffQuota(c: Ctx) {
  if (!c.ctx.config.enforceWeeklyOffQuota) return;
  const weeks = [...new Set(c.ctx.dates.map((d) => isoWeekKey(d)))].sort();

  for (const emp of c.ctx.employees) {
    if (emp.status !== "ACTIVE") continue;
    const quota = emp.weeklyOffQuota;
    if (quota <= 0) continue;

    for (const week of weeks) {
      const datesInWeek = c.ctx.dates.filter((d) => isoWeekKey(d) === week);
      if (datesInWeek.length < WEEK_QUOTA_MIN_DAYS) continue;
      const offs = datesInWeek.filter((d) => {
        const day = c.dayByKey.get(`${emp.id}|${d}`);
        return day != null && day.dayType !== "WORK";
      });
      if (offs.length >= quota) continue;

      push(c, {
        severity: "HARD",
        code: HARD_CODES.H09_WEEKLY_OFF_QUOTA,
        title: `${emp.name} has ${offs.length} off day(s) in week ${week}, needs ${quota}`,
        explanation:
          `${emp.name} is entitled to ${quota} off day(s) per week but the roster gives them ` +
          `${offs.length} in ${week} (${datesInWeek[0]} to ${datesInWeek[datesInWeek.length - 1]}). ` +
          `This usually means they are the sole resource for a process that operates every day.`,
        recommendation:
          `Arrange backup cover for one day in this week so ${emp.name} can take their off, ` +
          `or reduce the client's coverage requirement for a single day.`,
        date: datesInWeek[0],
        employeeId: emp.id,
        brandProcessId: null,
        context: { week, offs: offs.length, quota, datesInWeek },
      });
    }
  }
}

// -------------------------------------------------------------- soft checks

function checkSoftPreferences(c: Ctx) {
  for (const emp of c.ctx.employees) {
    if (emp.status !== "ACTIVE") continue;
    const av = c.availability.byEmployee.get(emp.id);
    const preferred = av?.preferredOffDays ?? new Set<DayOfWeek>();
    if (!preferred.size) continue;

    const workedOnPreferred = c.ctx.dates.filter((d) => {
      if (!preferred.has(dayOfWeek(d))) return false;
      const day = c.dayByKey.get(`${emp.id}|${d}`);
      return day?.dayType === "WORK";
    });
    if (!workedOnPreferred.length) continue;

    const prefNames = [...preferred].sort().map((d) => weekdayName(d)).join("/");
    push(c, {
      severity: "SOFT",
      code: SOFT_CODES.S01_PREFERRED_OFF_VIOLATED,
      title: `${emp.name} worked ${workedOnPreferred.length} of their preferred ${prefNames} off day(s)`,
      explanation:
        `${emp.name} prefers ${prefNames} off. They are rostered to work on ` +
        `${workedOnPreferred.slice(0, 6).join(", ")}${workedOnPreferred.length > 6 ? ", ..." : ""}. ` +
        `This is a preference, not an entitlement - client coverage correctly took priority - but ` +
        `it is worth watching if it repeats month after month.`,
      recommendation: `If this recurs, assign a second resource to ${emp.name}'s fragile processes so their preference can be honoured.`,
      date: workedOnPreferred[0],
      employeeId: emp.id,
      brandProcessId: null,
      context: { dates: workedOnPreferred, preferred: [...preferred] },
    });
  }
}

function checkWorkloadBalance(c: Ctx) {
  const active = c.ctx.employees.filter((e) => e.status === "ACTIVE");
  if (active.length < 3) return;

  const load = active.map((e) => ({
    id: e.id,
    name: e.name,
    days: c.ctx.dates.filter((d) => c.dayByKey.get(`${e.id}|${d}`)?.dayType === "WORK").length,
  }));
  const mean = load.reduce((a, b) => a + b.days, 0) / load.length;
  if (mean <= 0) return;

  // Flag anyone more than 25% above the team mean - that is a real imbalance,
  // not statistical noise on a 28-31 day month.
  const threshold = mean * 1.25;
  for (const l of load.sort((a, b) => b.days - a.days)) {
    if (l.days <= threshold) break;
    push(c, {
      severity: "SOFT",
      code: SOFT_CODES.S02_WORKLOAD_IMBALANCE,
      title: `${l.name} works ${l.days} days vs a team average of ${mean.toFixed(1)}`,
      explanation:
        `${l.name} is rostered ${l.days} working day(s) this month, ${Math.round(
          ((l.days - mean) / mean) * 100,
        )}% above the team average of ${mean.toFixed(1)}. Sustained imbalance is the leading ` +
        `indicator of attrition in support operations.`,
      recommendation: `Share some of ${l.name}'s brand-processes with another trained employee.`,
      date: null,
      employeeId: l.id,
      brandProcessId: null,
      context: { days: l.days, teamMean: Math.round(mean * 10) / 10 },
    });
  }
}

function checkConsecutiveDays(c: Ctx) {
  for (const emp of c.ctx.employees) {
    if (emp.status !== "ACTIVE") continue;
    const limit = emp.maxConsecutiveWorkDays || c.ctx.config.maxConsecutiveWorkDaysDefault;
    let run = 0;
    let runStart: ISODate | null = null;
    let worst = 0;
    let worstStart: ISODate | null = null;

    for (const d of c.ctx.dates) {
      const working = c.dayByKey.get(`${emp.id}|${d}`)?.dayType === "WORK";
      if (working) {
        if (run === 0) runStart = d;
        run++;
        if (run > worst) {
          worst = run;
          worstStart = runStart;
        }
      } else {
        run = 0;
      }
    }

    if (worst <= limit) continue;
    push(c, {
      severity: "SOFT",
      code: SOFT_CODES.S03_CONSECUTIVE_DAYS,
      title: `${emp.name} works ${worst} consecutive days (limit ${limit})`,
      explanation:
        `${emp.name} has an unbroken run of ${worst} working days starting ${worstStart}, against ` +
        `a configured limit of ${limit}. This normally happens when they are the only resource ` +
        `for a process that operates every day.`,
      recommendation: `Insert a break in this run by arranging backup cover, or raise ${emp.name}'s limit if they have agreed to it.`,
      date: worstStart,
      employeeId: emp.id,
      brandProcessId: null,
      context: { run: worst, limit, startedOn: worstStart },
    });
  }
}

function checkWeekendBalance(c: Ctx) {
  const active = c.ctx.employees.filter((e) => e.status === "ACTIVE");
  if (active.length < 4) return;
  const weekendDates = c.ctx.dates.filter((d) => {
    const w = dayOfWeek(d);
    return w === 0 || w === 6;
  });
  if (!weekendDates.length) return;

  const counts = active.map((e) => ({
    id: e.id,
    name: e.name,
    n: weekendDates.filter((d) => c.dayByKey.get(`${e.id}|${d}`)?.dayType === "WORK").length,
  }));
  const mean = counts.reduce((a, b) => a + b.n, 0) / counts.length;
  if (mean <= 0) return;

  for (const x of counts.sort((a, b) => b.n - a.n)) {
    if (x.n <= Math.max(mean * 1.6, mean + 2)) break;
    push(c, {
      severity: "SOFT",
      code: SOFT_CODES.S04_WEEKEND_IMBALANCE,
      title: `${x.name} works ${x.n} of ${weekendDates.length} weekend days`,
      explanation:
        `${x.name} carries ${x.n} weekend duties against a team average of ${mean.toFixed(1)}. ` +
        `Weekend load should rotate across the eligible pool.`,
      recommendation: `Rotate weekend duty for ${x.name}'s brand-processes with another trained employee.`,
      date: null,
      employeeId: x.id,
      brandProcessId: null,
      context: { weekendDays: x.n, teamMean: Math.round(mean * 10) / 10 },
    });
  }
}

// ------------------------------------------------------------------- risks

function checkRisks(c: Ctx) {
  // I01 - single points of failure among brand-processes that actually operate.
  for (const bp of c.ctx.brandProcesses) {
    if (!bp.active) continue;
    const pool = c.eligibility.assignedTo.get(bp.id) ?? [];
    if (pool.length !== 1) continue;
    const operatingDays = c.ctx.dates.filter((d) => isOperatingDay(bp, d, c.holidays)).length;
    if (!operatingDays) continue;
    const backups = (c.eligibility.skilledIn.get(bp.processId) ?? []).filter(
      (id) => !pool.includes(id),
    );
    push(c, {
      severity: "INFO",
      code: INFO_CODES.I01_SINGLE_POINT_OF_FAILURE,
      title: `${bpLabel(c, bp.id)} depends entirely on ${nameOf(c, pool[0])}`,
      explanation:
        `${nameOf(c, pool[0])} is the only employee assigned to ${bpLabel(c, bp.id)}, which ` +
        `operates on ${operatingDays} day(s) this month. If they call in sick, this client loses ` +
        `cover immediately. ${
          backups.length
            ? `${backups.length} employee(s) hold the skill and could step in.`
            : `No other employee holds the required skill.`
        }`,
      recommendation: backups.length
        ? `Pre-approve ${backups.slice(0, 3).map((id) => nameOf(c, id)).join(", ")} as named backup for this process.`
        : `Cross-train a second employee on ${c.processById.get(bp.processId)?.name ?? "this process"}.`,
      date: null,
      employeeId: pool[0],
      brandProcessId: bp.id,
      context: { operatingDays, backupCandidates: backups.length },
    });
  }

  // I02 - backfill deviations, grouped per employee for a readable list.
  const backfillByEmp = new Map<string, { date: ISODate; brandProcessId: string }[]>();
  const overrides: RosterDayPlan[] = [];
  for (const day of c.snapshot.days) {
    if (day.isManualOverride) overrides.push(day);
    for (const a of day.assignments) {
      if (!a.isBackfill) continue;
      backfillByEmp.set(day.employeeId, [
        ...(backfillByEmp.get(day.employeeId) ?? []),
        { date: day.date, brandProcessId: a.brandProcessId },
      ]);
    }
  }

  for (const [empId, items] of [...backfillByEmp.entries()].sort()) {
    push(c, {
      severity: "INFO",
      code: INFO_CODES.I02_BACKFILL_USED,
      title: `${nameOf(c, empId)} provides backup cover on ${items.length} day(s)`,
      explanation:
        `${nameOf(c, empId)} is covering ${[...new Set(items.map((i) => bpLabel(c, i.brandProcessId)))].join(
          ", ",
        )} outside their standing assignment on ${items
          .slice(0, 6)
          .map((i) => i.date)
          .join(", ")}${items.length > 6 ? ", ..." : ""}. This protected client coverage but it is a ` +
        `deviation from the planned staffing model, so it is surfaced rather than hidden.`,
      recommendation: `If this is working well, make it permanent by creating a standing assignment for ${nameOf(c, empId)}.`,
      date: items[0].date,
      employeeId: empId,
      brandProcessId: items[0].brandProcessId,
      context: { count: items.length, items },
    });
  }

  if (overrides.length) {
    push(c, {
      severity: "INFO",
      code: INFO_CODES.I03_MANUAL_OVERRIDE,
      title: `${overrides.length} manual override(s) in force`,
      explanation:
        `A manager has manually edited ${overrides.length} employee-day(s). These are preserved ` +
        `when the roster is regenerated, which is why a regenerated roster may differ from a ` +
        `clean-slate run.`,
      recommendation: "Review the overrides before publishing so they are intentional.",
      date: overrides[0].date,
      employeeId: overrides[0].employeeId,
      brandProcessId: null,
      context: {
        count: overrides.length,
        days: overrides.slice(0, 20).map((o) => ({ employeeId: o.employeeId, date: o.date })),
      },
    });
  }
}
