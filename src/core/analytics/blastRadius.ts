/**
 * Blast Radius Analysis.
 *
 * "Priya just called in sick for the 14th to the 18th. What breaks?"
 *
 * Given an employee and a set of dates, this walks every brand-process they
 * serve, re-evaluates the coverage requirement for each affected date, and
 * reports exactly which clients, processes and days are exposed - separating
 * the cases that self-heal (another assigned colleague is already working)
 * from the cases that need a decision.
 */

import { buildAvailabilityIndex } from "../availability";
import { formatDateLong } from "../calendar";
import { buildEligibilityIndex } from "../eligibility";
import {
  buildHolidayIndex,
  dedicationClash,
  isOperatingDay,
  requiredStaff,
} from "../operatingCalendar";
import type {
  BrandProcess,
  ISODate,
  RosterSnapshot,
  SchedulingContext,
} from "../types";

export type ImpactSeverity = "CRITICAL" | "DEGRADED" | "ABSORBED";

export interface AffectedCell {
  date: ISODate;
  brandProcessId: string;
  brandId: string;
  brandName: string;
  brandTier: string;
  processId: string;
  processName: string;
  required: number;
  /** Coverage after removing the employee, counting only people already rostered. */
  remaining: number;
  severity: ImpactSeverity;
  /** Colleagues already rostered on this cell. */
  remainingEmployeeIds: string[];
  /** Employees who could be pulled in (assigned but off, or skilled backups). */
  rescueCandidateIds: string[];
  explanation: string;
}

export interface BlastRadiusReport {
  employeeId: string;
  employeeName: string;
  dates: ISODate[];
  affectedBrandIds: string[];
  affectedBrandNames: string[];
  affectedProcessNames: string[];
  cells: AffectedCell[];
  summary: {
    totalAffectedCells: number;
    critical: number;
    degraded: number;
    absorbed: number;
    brandsAtRisk: number;
    enterpriseBrandsAtRisk: number;
    /** True when nothing breaks - the absence is fully absorbed. */
    safe: boolean;
  };
  headline: string;
}

export function analyseBlastRadius(
  ctx: SchedulingContext,
  snapshot: RosterSnapshot,
  employeeId: string,
  dates: ISODate[],
): BlastRadiusReport {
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

  const emp = ctx.employees.find((e) => e.id === employeeId);
  const empName = emp?.name ?? employeeId;
  const brandById = new Map(ctx.brands.map((b) => [b.id, b]));
  const processById = new Map(ctx.processes.map((p) => [p.id, p]));
  const bpById = new Map(ctx.brandProcesses.map((b) => [b.id, b]));
  const shiftById = new Map(ctx.shifts.map((sh) => [sh.id, sh]));
  const empById = new Map(ctx.employees.map((e) => [e.id, e]));

  const dayByKey = new Map<string, (typeof snapshot.days)[number]>();
  for (const d of snapshot.days) dayByKey.set(`${d.employeeId}|${d.date}`, d);

  const targetDates = dates.filter((d) => ctx.dates.includes(d)).sort();

  // Every brand-process the employee could be covering: their standing
  // assignments, plus anything they are actually rostered on (backfill).
  const served = new Set<string>(eligibility.assignmentsOf.get(employeeId) ?? []);
  for (const d of targetDates) {
    const day = dayByKey.get(`${employeeId}|${d}`);
    if (day?.dayType === "WORK") for (const a of day.assignments) served.add(a.brandProcessId);
  }

  const cells: AffectedCell[] = [];

  for (const bpId of [...served].sort()) {
    const bp = bpById.get(bpId);
    if (!bp || !bp.active) continue;
    const brand = brandById.get(bp.brandId);
    const proc = processById.get(bp.processId);

    for (const date of targetDates) {
      if (!isOperatingDay(bp, date, holidays)) continue;
      const required = requiredStaff(bp, date, ctx.coverageOverrides);
      if (required <= 0) continue;

      // Who is rostered on this cell right now, excluding our employee?
      const rostered: string[] = [];
      for (const other of eligibility.assignedTo.get(bpId) ?? []) {
        if (other === employeeId) continue;
        const day = dayByKey.get(`${other}|${date}`);
        if (day?.dayType === "WORK" && day.assignments.some((a) => a.brandProcessId === bpId)) {
          rostered.push(other);
        }
      }
      // Anyone covering as a backup also counts.
      for (const day of snapshot.days) {
        if (day.date !== date || day.employeeId === employeeId) continue;
        if (day.dayType !== "WORK") continue;
        if (!day.assignments.some((a) => a.brandProcessId === bpId)) continue;
        if (!rostered.includes(day.employeeId)) rostered.push(day.employeeId);
      }

      const remaining = rostered.length;
      // Was the employee actually holding this cell up? If they were already
      // off that day, their absence changes nothing here.
      const wasCovering =
        dayByKey.get(`${employeeId}|${date}`)?.dayType === "WORK" &&
        (dayByKey.get(`${employeeId}|${date}`)?.assignments ?? []).some(
          (a) => a.brandProcessId === bpId,
        );
      if (!wasCovering) continue;

      /*
       * Who could rescue it: assigned colleagues who are free that day, plus
       * trained backups, excluding anyone hard-blocked AND anyone who already
       * holds work that needs undivided attention in an overlapping shift.
       *
       * That last check is what makes this agree with the scheduling engine.
       * Without it the analysis counted the one other escalations specialist
       * as available while he was already on another client's escalations desk
       * that evening, and reported a broken cell as merely "degraded, somebody
       * can step in" - advice that would have sent the manager to a person who
       * cannot take the work.
       */
      const canRescue = (candidate: string): boolean => {
        if (candidate === employeeId || rostered.includes(candidate)) return false;
        if (availability.byEmployee.get(candidate)?.hardBlocks.has(date)) return false;
        const day = dayByKey.get(`${candidate}|${date}`);
        const held = (day?.assignments ?? [])
          .map((a) => bpById.get(a.brandProcessId))
          .filter((b): b is BrandProcess => b != null);
        if (dedicationClash(bp, held, processById, shiftById)) return false;
        // A full day is a full day, even without a dedication clash.
        const emp = ctx.employees.find((e) => e.id === candidate);
        if (day?.dayType === "WORK" && emp && (day.assignments.length ?? 0) >= emp.maxDailyAssignments) {
          return false;
        }
        return true;
      };

      const rescue = new Set<string>();
      for (const other of eligibility.assignedTo.get(bpId) ?? []) {
        if (canRescue(other)) rescue.add(other);
      }
      for (const skilled of eligibility.skilledIn.get(bp.processId) ?? []) {
        if (canRescue(skilled)) rescue.add(skilled);
      }

      let severity: ImpactSeverity;
      if (remaining >= required) severity = "ABSORBED";
      else if (rescue.size > 0) severity = "DEGRADED";
      else severity = "CRITICAL";

      const rescueNames = [...rescue]
        .map((id) => empById.get(id)?.name ?? id)
        .sort()
        .slice(0, 4);

      cells.push({
        date,
        brandProcessId: bpId,
        brandId: bp.brandId,
        brandName: brand?.name ?? bp.brandId,
        brandTier: brand?.tier ?? "GROWTH",
        processId: bp.processId,
        processName: proc?.name ?? bp.processId,
        required,
        remaining,
        severity,
        remainingEmployeeIds: rostered.sort(),
        rescueCandidateIds: [...rescue].sort(),
        explanation:
          severity === "ABSORBED"
            ? `${brand?.name} / ${proc?.name} still has ${remaining} of ${required} required staff on ` +
              `${formatDateLong(date)} without ${empName} - the team absorbs this absence.`
            : severity === "DEGRADED"
              ? `${brand?.name} / ${proc?.name} drops to ${remaining} of ${required} on ` +
                `${formatDateLong(date)}. ${rescue.size} trained employee(s) are free and could cover: ` +
                `${rescueNames.join(", ")}.`
              : `${brand?.name} / ${proc?.name} drops to ${remaining} of ${required} on ` +
                `${formatDateLong(date)} and nobody else is available or trained. This client ` +
                `loses coverage unless the requirement is renegotiated.`,
      });
    }
  }

  cells.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.brandName.localeCompare(b.brandName) ||
      a.processName.localeCompare(b.processName),
  );

  const critical = cells.filter((c) => c.severity === "CRITICAL").length;
  const degraded = cells.filter((c) => c.severity === "DEGRADED").length;
  const absorbed = cells.filter((c) => c.severity === "ABSORBED").length;
  const atRiskCells = cells.filter((c) => c.severity !== "ABSORBED");
  const brandsAtRisk = new Set(atRiskCells.map((c) => c.brandId));
  const enterpriseAtRisk = new Set(
    atRiskCells.filter((c) => c.brandTier === "ENTERPRISE").map((c) => c.brandId),
  );

  const affectedBrandIds = [...new Set(cells.map((c) => c.brandId))].sort();

  const headline =
    cells.length === 0
      ? `${empName} is not covering any operating brand-process on the selected date(s). No impact.`
      : critical > 0
        ? `${empName}'s absence breaks ${critical} client-day(s) with no available cover, across ` +
          `${brandsAtRisk.size} brand(s).`
        : degraded > 0
          ? `${empName}'s absence exposes ${degraded} client-day(s) across ${brandsAtRisk.size} ` +
            `brand(s), all of which have a trained employee available to step in.`
          : `${empName}'s absence is fully absorbed - ${absorbed} client-day(s) remain covered by colleagues.`;

  return {
    employeeId,
    employeeName: empName,
    dates: targetDates,
    affectedBrandIds,
    affectedBrandNames: affectedBrandIds.map((id) => brandById.get(id)?.name ?? id),
    affectedProcessNames: [...new Set(cells.map((c) => c.processName))].sort(),
    cells,
    summary: {
      totalAffectedCells: cells.length,
      critical,
      degraded,
      absorbed,
      brandsAtRisk: brandsAtRisk.size,
      enterpriseBrandsAtRisk: enterpriseAtRisk.size,
      safe: critical === 0 && degraded === 0,
    },
    headline,
  };
}
