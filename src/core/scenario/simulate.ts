/**
 * What-If Scenario Simulator.
 *
 * The simulator never touches the published roster. It clones the scheduling
 * context, applies the proposed changes to the *clone*, re-runs the real engine
 * and the real validator, and reports the difference. That the simulation uses
 * the production engine rather than an approximation is the whole point: what
 * the manager previews is exactly what they will get if they commit.
 */

import { validateRoster } from "../validation/validate";
import { generateRoster } from "../engine/generate";
import { buildCoverageMatrix } from "../analytics/coverage";
import { buildFairnessReport } from "../analytics/fairness";
import type {
  GeneratedRoster,
  ISODate,
  RosterSnapshot,
  SchedulingContext,
  ValidationResult,
} from "../types";

export type ScenarioChange =
  | {
      kind: "EMPLOYEE_UNAVAILABLE";
      employeeId: string;
      startDate: ISODate;
      endDate: ISODate;
      reason?: string;
    }
  | {
      kind: "LEAVE_REQUEST";
      employeeId: string;
      startDate: ISODate;
      endDate: ISODate;
      leaveType?: "PLANNED" | "SICK" | "COMP_OFF" | "UNPAID" | "EMERGENCY";
      reason?: string;
    }
  | {
      kind: "COVERAGE_REQUIREMENT";
      brandProcessId: string;
      date?: ISODate | null;
      dayOfWeek?: number | null;
      minStaff: number;
    }
  | {
      kind: "CALENDAR_CHANGE";
      brandProcessId: string;
      calendarType: SchedulingContext["brandProcesses"][number]["calendarType"];
    }
  | {
      kind: "ADD_ASSIGNMENT";
      employeeId: string;
      brandProcessId: string;
    }
  | {
      kind: "REMOVE_ASSIGNMENT";
      employeeId: string;
      brandProcessId: string;
    };

export interface ScenarioDiff {
  employeesAffected: {
    employeeId: string;
    name: string;
    daysChanged: { date: ISODate; from: string; to: string }[];
  }[];
  coverage: {
    baseGapCells: number;
    scenarioGapCells: number;
    delta: number;
    newlyBrokenCells: { brandProcessId: string; brandName: string; processName: string; date: ISODate }[];
    newlyFixedCells: { brandProcessId: string; brandName: string; processName: string; date: ISODate }[];
  };
  validation: {
    baseHard: number;
    scenarioHard: number;
    baseSoft: number;
    scenarioSoft: number;
  };
  fairness: {
    baseSpread: number;
    scenarioSpread: number;
    baseGini: number;
    scenarioGini: number;
  };
  verdict: "SAFE" | "DEGRADED" | "BREAKS_COVERAGE";
  headline: string;
}

export interface ScenarioResult {
  changes: ScenarioChange[];
  scenarioRoster: GeneratedRoster;
  scenarioValidation: ValidationResult;
  baseValidation: ValidationResult;
  diff: ScenarioDiff;
}

/** Deep-ish clone sufficient for the arrays the engine reads. */
function cloneContext(ctx: SchedulingContext): SchedulingContext {
  return {
    ...ctx,
    dates: [...ctx.dates],
    config: { ...ctx.config },
    pods: ctx.pods.map((x) => ({ ...x })),
    employees: ctx.employees.map((x) => ({ ...x, preferredWeeklyOffs: [...x.preferredWeeklyOffs] })),
    brands: ctx.brands.map((x) => ({ ...x })),
    processes: ctx.processes.map((x) => ({ ...x })),
    brandProcesses: ctx.brandProcesses.map((x) => ({
      ...x,
      customOperatingDays: [...x.customOperatingDays],
    })),
    shifts: ctx.shifts.map((x) => ({ ...x })),
    assignments: ctx.assignments.map((x) => ({ ...x })),
    skills: ctx.skills.map((x) => ({ ...x })),
    weeklyOffRules: ctx.weeklyOffRules.map((x) => ({ ...x })),
    coverageOverrides: ctx.coverageOverrides.map((x) => ({ ...x })),
    publicHolidays: ctx.publicHolidays.map((x) => ({ ...x })),
    leaveRequests: ctx.leaveRequests.map((x) => ({ ...x })),
    compOffs: ctx.compOffs.map((x) => ({ ...x })),
    availabilityExceptions: ctx.availabilityExceptions.map((x) => ({ ...x })),
  };
}

export function applyChanges(
  ctx: SchedulingContext,
  changes: ScenarioChange[],
): SchedulingContext {
  const next = cloneContext(ctx);
  let seq = 0;
  const nextId = (p: string) => `sim-${p}-${++seq}`;

  for (const ch of changes) {
    switch (ch.kind) {
      case "EMPLOYEE_UNAVAILABLE": {
        for (const d of next.dates) {
          if (d < ch.startDate || d > ch.endDate) continue;
          next.availabilityExceptions.push({
            id: nextId("unavail"),
            employeeId: ch.employeeId,
            date: d,
            status: "UNAVAILABLE",
            reason: ch.reason ?? "Simulated unavailability",
          });
        }
        break;
      }
      case "LEAVE_REQUEST": {
        next.leaveRequests.push({
          id: nextId("leave"),
          employeeId: ch.employeeId,
          startDate: ch.startDate,
          endDate: ch.endDate,
          type: ch.leaveType ?? "PLANNED",
          status: "APPROVED",
          reason: ch.reason ?? "Simulated leave",
        });
        break;
      }
      case "COVERAGE_REQUIREMENT": {
        next.coverageOverrides.push({
          id: nextId("cov"),
          brandProcessId: ch.brandProcessId,
          date: ch.date ?? null,
          dayOfWeek: (ch.dayOfWeek ?? null) as never,
          minStaff: ch.minStaff,
          note: "Simulated coverage requirement",
        });
        break;
      }
      case "CALENDAR_CHANGE": {
        const bp = next.brandProcesses.find((b) => b.id === ch.brandProcessId);
        if (bp) bp.calendarType = ch.calendarType;
        break;
      }
      case "ADD_ASSIGNMENT": {
        const exists = next.assignments.some(
          (a) => a.employeeId === ch.employeeId && a.brandProcessId === ch.brandProcessId,
        );
        if (!exists) {
          next.assignments.push({
            id: nextId("assign"),
            employeeId: ch.employeeId,
            brandProcessId: ch.brandProcessId,
            isPrimary: false,
            effectiveFrom: next.dates[0],
            effectiveTo: null,
          });
        }
        break;
      }
      case "REMOVE_ASSIGNMENT": {
        next.assignments = next.assignments.filter(
          (a) => !(a.employeeId === ch.employeeId && a.brandProcessId === ch.brandProcessId),
        );
        break;
      }
    }
  }

  return next;
}

export function simulate(
  ctx: SchedulingContext,
  baseSnapshot: RosterSnapshot,
  changes: ScenarioChange[],
): ScenarioResult {
  const scenarioCtx = applyChanges(ctx, changes);
  const scenarioRoster = generateRoster(scenarioCtx);

  const baseValidation = validateRoster(ctx, baseSnapshot);
  const scenarioValidation = validateRoster(scenarioCtx, {
    month: scenarioRoster.month,
    days: scenarioRoster.days,
  });

  const baseCoverage = buildCoverageMatrix(ctx, baseSnapshot);
  const scenarioCoverage = buildCoverageMatrix(scenarioCtx, {
    month: scenarioRoster.month,
    days: scenarioRoster.days,
  });

  const baseFairness = buildFairnessReport(ctx, baseSnapshot);
  const scenarioFairness = buildFairnessReport(scenarioCtx, {
    month: scenarioRoster.month,
    days: scenarioRoster.days,
  });

  // --- per-employee day-type changes
  const baseByKey = new Map(baseSnapshot.days.map((d) => [`${d.employeeId}|${d.date}`, d]));
  const empById = new Map(ctx.employees.map((e) => [e.id, e]));
  const changedByEmp = new Map<string, { date: ISODate; from: string; to: string }[]>();

  for (const d of scenarioRoster.days) {
    const before = baseByKey.get(`${d.employeeId}|${d.date}`);
    if (!before) continue;
    const beforeSig = `${before.dayType}:${before.assignments
      .map((a) => a.brandProcessId)
      .sort()
      .join(",")}`;
    const afterSig = `${d.dayType}:${d.assignments
      .map((a) => a.brandProcessId)
      .sort()
      .join(",")}`;
    if (beforeSig === afterSig) continue;
    changedByEmp.set(d.employeeId, [
      ...(changedByEmp.get(d.employeeId) ?? []),
      { date: d.date, from: before.dayType, to: d.dayType },
    ]);
  }

  // --- coverage cell deltas
  const baseGapSet = new Set<string>();
  for (const row of baseCoverage.rows) {
    for (const cell of row.cells) if (cell.status === "GAP") baseGapSet.add(`${cell.brandProcessId}|${cell.date}`);
  }
  const scenGapSet = new Set<string>();
  const labelOf = new Map<string, { brandName: string; processName: string }>();
  for (const row of scenarioCoverage.rows) {
    labelOf.set(row.brandProcessId, { brandName: row.brandName, processName: row.processName });
    for (const cell of row.cells) if (cell.status === "GAP") scenGapSet.add(`${cell.brandProcessId}|${cell.date}`);
  }

  const newlyBroken = [...scenGapSet]
    .filter((k) => !baseGapSet.has(k))
    .sort()
    .map((k) => {
      const [brandProcessId, date] = k.split("|");
      return {
        brandProcessId,
        date,
        brandName: labelOf.get(brandProcessId)?.brandName ?? "?",
        processName: labelOf.get(brandProcessId)?.processName ?? "?",
      };
    });
  const newlyFixed = [...baseGapSet]
    .filter((k) => !scenGapSet.has(k))
    .sort()
    .map((k) => {
      const [brandProcessId, date] = k.split("|");
      return {
        brandProcessId,
        date,
        brandName: labelOf.get(brandProcessId)?.brandName ?? "?",
        processName: labelOf.get(brandProcessId)?.processName ?? "?",
      };
    });

  /*
   * Both sides are judged by the same validator, so the comparison is
   * apples to apples:
   *  - BREAKS_COVERAGE: a client-day that was covered no longer is. This is
   *    the only outcome that makes the change unpublishable.
   *  - DEGRADED: coverage holds, but people pay for it - more soft violations,
   *    or a wider spread of working days across the team.
   *  - SAFE: coverage holds and nobody is measurably worse off.
   */
  const peopleCostRose =
    scenarioValidation.softCount > baseValidation.softCount ||
    scenarioFairness.team.spreadWorkDays > baseFairness.team.spreadWorkDays;
  const verdict: ScenarioDiff["verdict"] =
    newlyBroken.length > 0 ? "BREAKS_COVERAGE" : peopleCostRose ? "DEGRADED" : "SAFE";

  const headline =
    newlyBroken.length > 0
      ? `This change breaks coverage on ${newlyBroken.length} client-day(s): ` +
        `${[...new Set(newlyBroken.map((n) => `${n.brandName} / ${n.processName}`))]
          .slice(0, 3)
          .join("; ")}${newlyBroken.length > 3 ? " and more" : ""}.`
      : changedByEmp.size === 0
        ? `This change has no effect on the roster.`
        : `Coverage holds. ${changedByEmp.size} employee(s) see schedule changes` +
          (scenarioValidation.softCount > baseValidation.softCount
            ? `, and soft-constraint violations rise from ${baseValidation.softCount} to ` +
              `${scenarioValidation.softCount}.`
            : scenarioFairness.team.spreadWorkDays > baseFairness.team.spreadWorkDays
              ? `, and the spread of working days across the team widens from ` +
                `${baseFairness.team.spreadWorkDays} to ${scenarioFairness.team.spreadWorkDays} days.`
              : `, with no increase in soft-constraint violations.`);

  return {
    changes,
    scenarioRoster,
    scenarioValidation,
    baseValidation,
    diff: {
      employeesAffected: [...changedByEmp.entries()]
        .map(([employeeId, daysChanged]) => ({
          employeeId,
          name: empById.get(employeeId)?.name ?? employeeId,
          daysChanged: daysChanged.sort((a, b) => a.date.localeCompare(b.date)),
        }))
        .sort((a, b) => b.daysChanged.length - a.daysChanged.length || a.name.localeCompare(b.name)),
      coverage: {
        baseGapCells: baseGapSet.size,
        scenarioGapCells: scenGapSet.size,
        delta: scenGapSet.size - baseGapSet.size,
        newlyBrokenCells: newlyBroken,
        newlyFixedCells: newlyFixed,
      },
      validation: {
        baseHard: baseValidation.hardCount,
        scenarioHard: scenarioValidation.hardCount,
        baseSoft: baseValidation.softCount,
        scenarioSoft: scenarioValidation.softCount,
      },
      fairness: {
        baseSpread: baseFairness.team.spreadWorkDays,
        scenarioSpread: scenarioFairness.team.spreadWorkDays,
        baseGini: baseFairness.team.giniWorkDays,
        scenarioGini: scenarioFairness.team.giniWorkDays,
      },
      verdict,
      headline,
    },
  };
}
