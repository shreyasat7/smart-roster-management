/**
 * Soft-constraint scoring.
 *
 * Produces a single 0-100 figure plus its components so the UI can show *why*
 * one roster is better than another. Used by the alternative-roster comparison
 * feature and reported on every generation.
 *
 * The four components mirror the soft constraints in the brief:
 *   fairness     - is the workload evenly spread?
 *   preference   - did people get the weekly off they asked for?
 *   consecutive  - did anyone work a dangerously long run?
 *   weekend      - are weekend duties shared rather than dumped on a few?
 */

import { dayOfWeek } from "../calendar";
import type { PlanState } from "./planState";

export interface ScoreBreakdown {
  fairness: number;
  preference: number;
  consecutive: number;
  weekend: number;
  total: number;
}

/** Coefficient of variation, mapped so that 0 spread => 1.0 and high spread => 0. */
function evennessScore(values: number[]): number {
  if (values.length <= 1) return 1;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean === 0) return 1;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  const cv = Math.sqrt(variance) / mean;
  return Math.max(0, 1 - cv * 2);
}

export function scoreBreakdown(state: PlanState): ScoreBreakdown {
  const cfg = state.ctx.config;
  const employees = state.ctx.employees.filter((e) => e.status === "ACTIVE");
  if (!employees.length) {
    return { fairness: 100, preference: 100, consecutive: 100, weekend: 100, total: 100 };
  }

  // --- fairness: spread of working days and of assignment volume
  const workDays = employees.map((e) => state.workDayCount(e.id));
  const assignCounts = employees.map((e) => state.assignmentCount(e.id));
  const fairness = (evennessScore(workDays) * 0.5 + evennessScore(assignCounts) * 0.5) * 100;

  // --- preference: of the dates falling on a preferred weekday, how many did
  //     the employee actually get off? Counting it the other way round (what
  //     share of off days landed on a preferred day) unfairly punished rosters
  //     that gave people *extra* days off.
  let prefTotal = 0;
  let prefHits = 0;
  for (const e of employees) {
    const av = state.availability.byEmployee.get(e.id);
    const preferred = av?.preferredOffDays ?? new Set();
    if (!preferred.size) continue;
    for (const d of state.ctx.dates) {
      if (!preferred.has(dayOfWeek(d))) continue;
      prefTotal++;
      if (!state.isWorking(e.id, d)) prefHits++;
    }
  }
  const preference = prefTotal === 0 ? 100 : (prefHits / prefTotal) * 100;

  // --- consecutive: penalty for exceeding each employee's own limit
  let overrun = 0;
  for (const e of employees) {
    const run = state.longestWorkRun(e.id);
    const limit = e.maxConsecutiveWorkDays || cfg.maxConsecutiveWorkDaysDefault;
    if (run > limit) overrun += run - limit;
  }
  const consecutive = Math.max(0, 100 - (overrun / employees.length) * 25);

  // --- weekend: spread of weekend working days
  const weekendDates = state.ctx.dates.filter((d) => {
    const w = dayOfWeek(d);
    return w === 0 || w === 6;
  });
  const weekendWork = employees.map(
    (e) => weekendDates.filter((d) => state.isWorking(e.id, d)).length,
  );
  const weekend = evennessScore(weekendWork) * 100;

  const weightSum =
    cfg.weightFairness + cfg.weightPreference + cfg.weightConsecutive + cfg.weightWeekend || 1;
  const total =
    (fairness * cfg.weightFairness +
      preference * cfg.weightPreference +
      consecutive * cfg.weightConsecutive +
      weekend * cfg.weightWeekend) /
    weightSum;

  return {
    fairness: Math.round(fairness * 10) / 10,
    preference: Math.round(preference * 10) / 10,
    consecutive: Math.round(consecutive * 10) / 10,
    weekend: Math.round(weekend * 10) / 10,
    total: Math.round(total * 10) / 10,
  };
}

export function softScore(state: PlanState): number {
  return scoreBreakdown(state).total;
}
