/**
 * Backup Resource Recommendations.
 *
 * Given a brand-process and a date that needs cover, rank every employee who
 * could realistically take it. The ranking is explainable by design: each
 * candidate carries the individual factor scores and a plain-English reason,
 * because a manager will not act on an opaque number.
 *
 * Factors, in order of weight:
 *   eligibility   a standing assignment beats a generic skill
 *   availability  already working that day beats having to give up an off day
 *   skill level   expert beats trained
 *   workload      lighter month beats a heavier one (protects fairness)
 *   capacity      spare daily capacity beats being at the limit
 *   familiarity   already serving this brand beats a cold start
 *   continuity    serving the same process elsewhere beats an unrelated one
 */

import { buildAvailabilityIndex, describeBlockReason } from "../availability";
import { isoWeekKey } from "../calendar";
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

export interface BackupCandidate {
  employeeId: string;
  empCode: string;
  name: string;
  podId: string;
  score: number;
  /** Highest-confidence recommendations first. */
  recommendation: "STRONG" | "VIABLE" | "LAST_RESORT" | "BLOCKED";
  hasStandingAssignment: boolean;
  hasProcessSkill: boolean;
  skillLevel: number;
  isWorkingThatDay: boolean;
  currentDailyLoad: number;
  dailyCapacity: number;
  monthWorkDays: number;
  servesSameBrand: boolean;
  servesSameProcess: boolean;
  requiresOffDayMove: boolean;
  shiftCompatible: boolean;
  blockedReason: string | null;
  factors: { label: string; points: number; note: string }[];
  reason: string;
}

export interface BackupRecommendation {
  brandProcessId: string;
  brandName: string;
  processName: string;
  date: ISODate;
  required: number;
  currentlyAssigned: number;
  shortfall: number;
  candidates: BackupCandidate[];
  /** Candidates that cannot help, with the reason, so the list is honest. */
  blocked: BackupCandidate[];
  headline: string;
}

export function recommendBackups(
  ctx: SchedulingContext,
  snapshot: RosterSnapshot,
  brandProcessId: string,
  date: ISODate,
  opts: { excludeEmployeeIds?: string[] } = {},
): BackupRecommendation {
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

  const bp = ctx.brandProcesses.find((b) => b.id === brandProcessId);
  const brand = bp ? ctx.brands.find((b) => b.id === bp.brandId) : undefined;
  const proc = bp ? ctx.processes.find((p) => p.id === bp.processId) : undefined;
  const exclude = new Set(opts.excludeEmployeeIds ?? []);

  const bpById = new Map(ctx.brandProcesses.map((b) => [b.id, b]));
  const processById = new Map(ctx.processes.map((p) => [p.id, p]));
  const shiftById = new Map(ctx.shifts.map((sh) => [sh.id, sh]));
  const dayByKey = new Map<string, (typeof snapshot.days)[number]>();
  for (const d of snapshot.days) dayByKey.set(`${d.employeeId}|${d.date}`, d);

  const monthWorkDays = new Map<string, number>();
  for (const e of ctx.employees) {
    monthWorkDays.set(
      e.id,
      ctx.dates.filter((d) => dayByKey.get(`${e.id}|${d}`)?.dayType === "WORK").length,
    );
  }

  const required = bp ? requiredStaff(bp, date, ctx.coverageOverrides) : 0;
  const currentlyAssigned = snapshot.days.filter(
    (d) =>
      d.date === date &&
      d.dayType === "WORK" &&
      d.assignments.some((a) => a.brandProcessId === brandProcessId) &&
      !exclude.has(d.employeeId),
  ).length;

  if (!bp) {
    return {
      brandProcessId,
      brandName: "?",
      processName: "?",
      date,
      required: 0,
      currentlyAssigned: 0,
      shortfall: 0,
      candidates: [],
      blocked: [],
      headline: "Unknown brand-process.",
    };
  }

  const skillByPair = new Map(ctx.skills.map((s) => [`${s.employeeId}:${s.processId}`, s.level]));
  const assignedHere = new Set(eligibility.assignedTo.get(brandProcessId) ?? []);

  const all: BackupCandidate[] = [];

  for (const emp of [...ctx.employees].sort((a, b) => a.empCode.localeCompare(b.empCode))) {
    if (emp.status !== "ACTIVE") continue;
    if (exclude.has(emp.id)) continue;

    const alreadyOnThisCell =
      dayByKey.get(`${emp.id}|${date}`)?.dayType === "WORK" &&
      (dayByKey.get(`${emp.id}|${date}`)?.assignments ?? []).some(
        (a) => a.brandProcessId === brandProcessId,
      );
    if (alreadyOnThisCell) continue;

    const skillLevel = skillByPair.get(`${emp.id}:${bp.processId}`) ?? 0;
    const hasStanding = assignedHere.has(emp.id);
    const hasSkill = skillLevel > 0;
    if (!hasStanding && !hasSkill) continue; // not eligible at all - never suggest

    const block = availability.byEmployee.get(emp.id)?.hardBlocks.get(date);
    const day = dayByKey.get(`${emp.id}|${date}`);
    const isWorking = day?.dayType === "WORK";
    const load = day?.assignments.length ?? 0;
    const shiftCompatible = !day?.shiftId || day.shiftId === bp.shiftId;
    const myBps = eligibility.assignmentsOf.get(emp.id) ?? [];
    const servesSameBrand = myBps.some(
      (id) => ctx.brandProcesses.find((x) => x.id === id)?.brandId === bp.brandId,
    );
    const servesSameProcess = myBps.some(
      (id) => ctx.brandProcesses.find((x) => x.id === id)?.processId === bp.processId,
    );

    const factors: { label: string; points: number; note: string }[] = [];
    let score = 0;

    if (block) {
      all.push({
        employeeId: emp.id,
        empCode: emp.empCode,
        name: emp.name,
        podId: emp.podId,
        score: 0,
        recommendation: "BLOCKED",
        hasStandingAssignment: hasStanding,
        hasProcessSkill: hasSkill,
        skillLevel,
        isWorkingThatDay: false,
        currentDailyLoad: load,
        dailyCapacity: emp.maxDailyAssignments,
        monthWorkDays: monthWorkDays.get(emp.id) ?? 0,
        servesSameBrand,
        servesSameProcess,
        requiresOffDayMove: false,
        shiftCompatible,
        blockedReason: `${describeBlockReason(block.reason)}${block.detail ? ` - ${block.detail}` : ""}`,
        factors: [],
        reason: `Unavailable on ${date}: ${describeBlockReason(block.reason)}.`,
      });
      continue;
    }

    // Two desks that each require undivided attention cannot be held by one
    // person in the same window. Without this check the recommender would
    // happily suggest the one other escalations specialist who is already on
    // an escalations desk that evening - advice the scheduling engine would
    // then refuse, sending the manager down a dead end.
    const heldThatDay = (day?.assignments ?? [])
      .map((a) => bpById.get(a.brandProcessId))
      .filter((b): b is BrandProcess => b != null);
    if (dedicationClash(bp, heldThatDay, processById, shiftById)) {
      const clashing = heldThatDay
        .filter((held) => dedicationClash(bp, [held], processById, shiftById))
        .map((held) => {
          const brand = ctx.brands.find((x) => x.id === held.brandId);
          const proc = processById.get(held.processId);
          return `${brand?.name ?? held.brandId} / ${proc?.name ?? held.processId}`;
        });
      all.push({
        employeeId: emp.id,
        empCode: emp.empCode,
        name: emp.name,
        podId: emp.podId,
        score: 0,
        recommendation: "BLOCKED",
        hasStandingAssignment: hasStanding,
        hasProcessSkill: hasSkill,
        skillLevel,
        isWorkingThatDay: isWorking,
        currentDailyLoad: load,
        dailyCapacity: emp.maxDailyAssignments,
        monthWorkDays: monthWorkDays.get(emp.id) ?? 0,
        servesSameBrand,
        servesSameProcess,
        requiresOffDayMove: false,
        shiftCompatible,
        blockedReason:
          `Already holding ${clashing.join(", ")} on this date, which needs undivided ` +
          `attention in an overlapping shift`,
        factors: [],
        reason:
          `${emp.name} is trained for this work but is already dedicated to ` +
          `${clashing.join(", ")} on ${date}. One person cannot give two clients ` +
          `undivided attention in the same window.`,
      });
      continue;
    }

    // --- eligibility
    if (hasStanding) {
      score += 40;
      factors.push({
        label: "Standing assignment",
        points: 40,
        note: "Already the designated owner of this brand-process",
      });
    } else {
      score += 15;
      factors.push({
        label: "Process skill only",
        points: 15,
        note: "Trained on this process but has no standing assignment to this brand",
      });
    }

    // --- availability
    const requiresOffMove = !isWorking;
    if (isWorking && shiftCompatible && load < emp.maxDailyAssignments) {
      score += 25;
      factors.push({
        label: "Already working",
        points: 25,
        note: `Rostered on ${date} with ${emp.maxDailyAssignments - load} slot(s) of spare capacity`,
      });
    } else if (isWorking && !shiftCompatible) {
      score += 5;
      factors.push({
        label: "Working, different shift",
        points: 5,
        note: "Would need a shift change on this date",
      });
    } else if (isWorking) {
      score += 8;
      factors.push({
        label: "Working but at capacity",
        points: 8,
        note: `Already carrying ${load} of ${emp.maxDailyAssignments} assignments`,
      });
    } else {
      score += 10;
      factors.push({
        label: "Rostered off",
        points: 10,
        note: "Would have to give up a weekly off, which must be moved elsewhere in the week",
      });
    }

    // --- skill depth
    const skillPts = skillLevel * 5;
    if (skillPts) {
      score += skillPts;
      factors.push({
        label: "Skill level",
        points: skillPts,
        note: ["", "Trained", "Proficient", "Expert"][Math.min(skillLevel, 3)],
      });
    }

    // --- workload fairness: reward the least loaded
    const loads = [...monthWorkDays.values()];
    const meanLoad = loads.length ? loads.reduce((a, b) => a + b, 0) / loads.length : 0;
    const mine = monthWorkDays.get(emp.id) ?? 0;
    const fairnessPts = Math.round(Math.max(-10, Math.min(15, (meanLoad - mine) * 1.5)));
    score += fairnessPts;
    factors.push({
      label: "Workload balance",
      points: fairnessPts,
      note:
        mine <= meanLoad
          ? `${mine} working days this month, at or below the team average of ${meanLoad.toFixed(1)}`
          : `${mine} working days this month, above the team average of ${meanLoad.toFixed(1)}`,
    });

    // --- familiarity
    if (servesSameBrand) {
      score += 10;
      factors.push({
        label: "Knows this brand",
        points: 10,
        note: `Already serves ${brand?.name} on another process`,
      });
    }
    if (servesSameProcess) {
      score += 6;
      factors.push({
        label: "Runs this process elsewhere",
        points: 6,
        note: `Runs ${proc?.name} for another brand`,
      });
    }

    const weekKey = isoWeekKey(date);
    const offsThisWeek = ctx.dates.filter(
      (d) => isoWeekKey(d) === weekKey && (dayByKey.get(`${emp.id}|${d}`)?.dayType ?? "WORK") !== "WORK",
    ).length;
    if (requiresOffMove && offsThisWeek <= emp.weeklyOffQuota) {
      score -= 12;
      factors.push({
        label: "Off-day quota tight",
        points: -12,
        note: `Only ${offsThisWeek} off day(s) in week ${weekKey}; pulling them in needs a replacement off`,
      });
    }

    const recommendation: BackupCandidate["recommendation"] =
      score >= 70 ? "STRONG" : score >= 45 ? "VIABLE" : "LAST_RESORT";

    const reasonParts: string[] = [];
    reasonParts.push(
      hasStanding
        ? `${emp.name} is already assigned to ${brand?.name} / ${proc?.name}`
        : `${emp.name} is trained on ${proc?.name} (${["", "trained", "proficient", "expert"][Math.min(skillLevel, 3)]})`,
    );
    if (isWorking && shiftCompatible && load < emp.maxDailyAssignments) {
      reasonParts.push(`is already working on ${date} with spare capacity`);
    } else if (requiresOffMove) {
      reasonParts.push(`is rostered off on ${date}, so their off day would need to move`);
    } else if (!shiftCompatible) {
      reasonParts.push(`is on a different shift that day`);
    } else {
      reasonParts.push(`is working but at their daily limit`);
    }
    if (servesSameBrand) reasonParts.push(`and already knows ${brand?.name}`);

    all.push({
      employeeId: emp.id,
      empCode: emp.empCode,
      name: emp.name,
      podId: emp.podId,
      score,
      recommendation,
      hasStandingAssignment: hasStanding,
      hasProcessSkill: hasSkill,
      skillLevel,
      isWorkingThatDay: isWorking,
      currentDailyLoad: load,
      dailyCapacity: emp.maxDailyAssignments,
      monthWorkDays: mine,
      servesSameBrand,
      servesSameProcess,
      requiresOffDayMove: requiresOffMove,
      shiftCompatible,
      blockedReason: null,
      factors,
      reason: `${reasonParts.join(", ")}.`,
    });
  }

  const candidates = all
    .filter((c) => c.recommendation !== "BLOCKED")
    .sort((a, b) => b.score - a.score || a.empCode.localeCompare(b.empCode));
  const blocked = all
    .filter((c) => c.recommendation === "BLOCKED")
    .sort((a, b) => a.empCode.localeCompare(b.empCode));

  const shortfall = Math.max(0, required - currentlyAssigned);
  const operating = isOperatingDay(bp, date, holidays);

  const headline = !operating
    ? `${brand?.name} / ${proc?.name} does not operate on ${date}, so no cover is needed.`
    : shortfall === 0
      ? `${brand?.name} / ${proc?.name} is already covered on ${date}. ${candidates.length} employee(s) could still step in if someone drops out.`
      : candidates.length === 0
        ? `No eligible employee can cover ${brand?.name} / ${proc?.name} on ${date}. ${blocked.length} trained employee(s) are unavailable.`
        : `${candidates.length} employee(s) can cover the ${shortfall}-person shortfall on ${date}. ` +
          `Best option: ${candidates[0].name} (score ${candidates[0].score}).`;

  return {
    brandProcessId,
    brandName: brand?.name ?? "?",
    processName: proc?.name ?? "?",
    date,
    required,
    currentlyAssigned,
    shortfall,
    candidates,
    blocked,
    headline,
  };
}
