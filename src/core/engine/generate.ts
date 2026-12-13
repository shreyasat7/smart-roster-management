/**
 * The deterministic roster generator.
 *
 * Determinism matters for an operational tool: the same inputs must always
 * produce the same roster, so a manager can re-run generation after a small
 * data fix and reason about what changed. There is no randomness anywhere -
 * every candidate list is sorted and every tie is broken by a stable key
 * (employee code, then date, then brand-process id).
 *
 * Strategy: priority-ordered constructive heuristic with a repair pass.
 * Hard constraints are enforced by construction (we never place work on a
 * hard-blocked day, never exceed capacity, never schedule a closed calendar).
 * Soft constraints are optimised by the ordering of choices and by a weighted
 * cost function. Whatever remains unsatisfiable is reported, never hidden.
 *
 * Phases
 *   1  index inputs (holidays, demand, availability, eligibility)
 *   2  pre-flight feasibility analysis  -> structural impossibilities
 *   3  seed every employee-day, honouring hard blocks
 *   4  grant weekly offs, cheapest-damage-first, respecting coverage
 *   5  place work assignments, criticality-first, respecting capacity/shift
 *   6  repair residual coverage gaps (move an off, then skill-pool backfill)
 *   7  collect statistics, decision log and the final feasibility verdict
 */

import { buildAvailabilityIndex, describeBlockReason } from "../availability";
import { dayOfWeek, formatDateLong, isoWeekKey, weekdayName } from "../calendar";
import { buildEligibilityIndex, backupCandidates } from "../eligibility";
import {
  buildDemand,
  buildHolidayIndex,
  shiftsOverlap,
} from "../operatingCalendar";
import type {
  DayOfWeek,
  DecisionLogEntry,
  GeneratedRoster,
  GenerationStats,
  Infeasibility,
  ISODate,
  RosterDayPlan,
  SchedulingContext,
} from "../types";
import { analyseFeasibility } from "./feasibility";
import { PlanState } from "./planState";
import { softScore } from "./score";

/** A week only earns an off-day quota when most of it falls in this month. */
const WEEK_QUOTA_MIN_DAYS = 4;
const MAX_REPAIR_ROUNDS = 6;
/**
 * Safety margin held back from each day's rescue budget.
 *
 * The budget is an upper bound on how many desks could be covered, but the
 * repair phase is greedy: it settles the scarcest cell first and never
 * backtracks, so it does not always achieve that bound. Spending the budget to
 * the last unit therefore produced rosters that were theoretically coverable
 * and practically one person short. Holding one slot per day back trades a
 * little preference satisfaction for a roster that actually closes.
 */
const RESCUE_BUDGET_RESERVE = 1;
// Cost weights for choosing which day an employee's weekly off lands on.
// Lower total cost wins; every one of these is a soft preference traded against
// the others, and none of them can override a hard constraint.
const DAMAGE_COST = 500;     // the off needs somebody else to cover
const PREFERENCE_COST = 120; // not the weekday the employee asked for
const WEEKEND_BONUS = 40;    // employee prefers to avoid weekend work
const OVERRUN_COST = 400;    // leaves a run longer than their limit
const SPACING_WEIGHT = 6;     // distance from evenly spaced offs

export interface GenerateOptions {
  /** Preserve these manual edits rather than re-deciding them. */
  pinned?: RosterDayPlan[];
}

export function generateRoster(
  ctx: SchedulingContext,
  options: GenerateOptions = {},
): GeneratedRoster {
  const startedAt = Date.now();
  const log: DecisionLogEntry[] = [];
  const infeasibilities: Infeasibility[] = [];

  // ----------------------------------------------------------------- phase 1
  const holidays = buildHolidayIndex(ctx.publicHolidays);
  const monthStart = ctx.dates[0];
  const monthEnd = ctx.dates[ctx.dates.length - 1];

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
    monthStart,
    monthEnd,
  );
  const demand = buildDemand(ctx.brandProcesses, ctx.dates, holidays, ctx.coverageOverrides);

  log.push({
    step: "index",
    message:
      `Indexed ${ctx.employees.length} employees, ${ctx.brandProcesses.length} brand-processes ` +
      `and ${demand.length} coverage cells across ${ctx.dates.length} days.`,
  });

  // ----------------------------------------------------------------- phase 2
  const feasibility = analyseFeasibility({ ctx, demand, holidays, availability, eligibility });
  infeasibilities.push(...feasibility.infeasibilities);
  log.push({
    step: "feasibility",
    message: feasibility.feasible
      ? `Pre-flight check passed: every coverage cell has at least one reachable resource. ` +
        `${feasibility.infeasibilities.length} risk(s) noted.`
      : `Pre-flight check found ${feasibility.impossibleCells.length} coverage cell(s) that ` +
        `cannot be staffed by any employee. These are reported rather than papered over.`,
  });

  const state = new PlanState({ ctx, holidays, availability, eligibility });
  state.initialise();

  // Re-apply manual edits so regeneration never silently discards them.
  const pinnedKeys = new Set<string>();
  for (const p of options.pinned ?? []) {
    const row = state.get(p.employeeId, p.date);
    if (!row) continue;
    row.dayType = p.dayType;
    row.isManualOverride = true;
    row.note = p.note ?? "Manual override preserved across regeneration";
    row.assignments = [];
    row.shiftId = null;
    pinnedKeys.add(`${p.employeeId}|${p.date}`);
    if (p.dayType === "WORK") {
      for (const a of p.assignments) {
        state.addAssignment(p.employeeId, p.date, a.brandProcessId, {
          isBackfill: a.isBackfill,
        });
      }
    }
  }
  if (pinnedKeys.size) {
    log.push({
      step: "pinned",
      message: `Preserved ${pinnedKeys.size} manual override(s) from the previous roster version.`,
    });
  }

  // Public holidays: an employee gets the day off only when every brand-process
  // they serve is closed. This is what keeps a 365-day client staffed on a
  // national holiday while everyone else is correctly shown as off.
  for (const emp of state.sortedEmployees()) {
    for (const date of ctx.dates) {
      if (pinnedKeys.has(`${emp.id}|${date}`)) continue;
      if (!holidays.closing.has(date)) continue;
      if (state.isOff(emp.id, date)) continue;
      const serves = state.assignedBrandProcesses(emp.id);
      const anyOpen = serves.some((bp) => state.operatesOn(bp.id, date));
      if (!anyOpen) {
        state.setDayType(
          emp.id,
          date,
          "PUBLIC_HOLIDAY",
          holidays.byDate.get(date)?.name ?? "Public holiday",
        );
      }
    }
  }

  // ----------------------------------------------------------------- phase 4
  // One shared, per-day budget of "who could take over somebody else's
  // dedicated desk today". Both the weekly-off pass and the idle-day pass spend
  // from it, because both of them remove people from the pool of possible
  // cover. Giving each pass its own view let the idle-day pass release exactly
  // the people the weekly-off pass had counted on.
  const rescueBudget = buildRescueBudget(state);
  const offStats = grantWeeklyOffs(state, pinnedKeys, log, rescueBudget);

  // Idle days: no assigned process operating and no cover needed -> off.
  const idleOffs = grantIdleDayOffs(state, pinnedKeys, rescueBudget);
  if (idleOffs) {
    log.push({
      step: "idle-off",
      message:
        `Rostered ${idleOffs} employee-day(s) off because none of their assigned brand-processes ` +
        `were operating and no other client needed cover. These remain available to the repair ` +
        `phase as movable off days.`,
    });
  }

  // ----------------------------------------------------------------- phase 5
  placeAssignments(state, log);

  // ----------------------------------------------------------------- phase 6
  const unresolved = repairCoverage(state, pinnedKeys, log);

  // ----------------------------------------------------------------- phase 7
  for (const cell of unresolved) {
    const bp = state.bpById.get(cell.brandProcessId);
    const brand = ctx.brands.find((b) => b.id === bp?.brandId);
    const proc = ctx.processes.find((p) => p.id === bp?.processId);
    const pool = eligibility.assignedTo.get(cell.brandProcessId) ?? [];
    const blocked = pool
      .map((id) => ({
        id,
        name: state.employeeById.get(id)?.name ?? id,
        block: availability.byEmployee.get(id)?.hardBlocks.get(cell.date),
      }))
      .filter((x) => x.block);

    infeasibilities.push({
      code: "F05_UNRESOLVED_COVERAGE_GAP",
      severity: "BLOCKING",
      date: cell.date,
      brandProcessId: cell.brandProcessId,
      employeeId: null,
      title: `Unresolved gap: ${brand?.name ?? "?"} / ${proc?.name ?? "?"} on ${formatDateLong(cell.date)}`,
      explanation:
        `After scheduling, this process still has ${state.coverCount(cell.brandProcessId, cell.date)} ` +
        `of ${state.requiredFor(cell.brandProcessId, cell.date)} required people on ` +
        `${formatDateLong(cell.date)}. ` +
        (blocked.length
          ? `Assigned employees unavailable that day: ${blocked
              .map((b) => `${b.name} (${describeBlockReason(b.block!.reason)})`)
              .join("; ")}. `
          : "") +
        `The engine exhausted off-day moves and trained backups without closing it.`,
      suggestions: [
        "Open the Conflict Centre and use Backup Recommendations for this date.",
        "Reschedule an approved leave that overlaps this date.",
        "Lower the minimum staffing for this date via a coverage override, with client agreement.",
        "Assign an additional employee to this brand-process.",
      ],
      context: {
        required: state.requiredFor(cell.brandProcessId, cell.date),
        covered: state.coverCount(cell.brandProcessId, cell.date),
      },
    });
  }

  const days = state.allDays();
  const stats = buildStats(state, demand, days, offStats, Date.now() - startedAt);
  const feasible = unresolved.length === 0 && feasibility.impossibleCells.length === 0;

  log.push({
    step: "result",
    message: feasible
      ? `Roster complete and feasible: ${stats.satisfiedCells}/${stats.demandCells} coverage cells ` +
        `satisfied, ${stats.totalAssignments} assignments, soft score ${stats.softScore}/100.`
      : `Roster generated but NOT feasible: ${unresolved.length} coverage gap(s) remain. ` +
        `Publishing is blocked until they are resolved.`,
  });

  return {
    month: ctx.month,
    feasible,
    days,
    infeasibilities,
    decisionLog: log,
    stats,
    config: ctx.config,
  };
}

// ---------------------------------------------------------------------------
// Phase 4 - weekly offs
// ---------------------------------------------------------------------------

interface OffStats {
  granted: number;
  quotaShortWeeks: number;
  preferenceHits: number;
  preferenceMisses: number;
}

function grantWeeklyOffs(
  state: PlanState,
  pinnedKeys: Set<string>,
  log: DecisionLogEntry[],
  rescueBudget: Map<ISODate, number>,
): OffStats {
  const stats: OffStats = {
    granted: 0,
    quotaShortWeeks: 0,
    preferenceHits: 0,
    preferenceMisses: 0,
  };
  const weeks = state.weekKeys();

  // Employees who serve the most fragile brand-processes are handled last:
  // by then the easier cases have taken their off days and we can see exactly
  // how little room is left for the constrained people.
  const employees = [...state.sortedEmployees()].sort((a, b) => {
    const fragility = (id: string) =>
      state
        .assignedBrandProcesses(id)
        .reduce(
          (n, bp) =>
            n + ((state.eligibility.assignedTo.get(bp.id) ?? []).length === 1 ? 1 : 0),
          0,
        );
    return fragility(a.id) - fragility(b.id) || a.empCode.localeCompare(b.empCode);
  });

  for (const emp of employees) {
    const av = state.availability.byEmployee.get(emp.id);
    const preferred = av?.preferredOffDays ?? new Set<DayOfWeek>();
    const quota = emp.weeklyOffQuota;
    if (quota <= 0) continue;

    for (const week of weeks) {
      const datesInWeek = state.datesInWeek(week);
      if (datesInWeek.length < WEEK_QUOTA_MIN_DAYS) continue;

      let have = state.offsInWeek(emp.id, week).length;
      if (have >= quota) continue;

      // Candidate days: currently planned as work, not pinned by a manual edit.
      const candidates = datesInWeek
        .filter((d) => state.isWorking(emp.id, d))
        .filter((d) => !pinnedKeys.has(`${emp.id}|${d}`));

      while (have < quota) {
        // Build every candidate the engine is allowed to use, then pick the
        // cheapest. Treating "breaks no coverage today" as an absolute gate
        // rather than a cost was why off days clustered at week boundaries:
        // when a week offered exactly one zero-damage day there was no choice
        // to make, and an employee could end up off on the Monday of one week
        // and the Sunday of the next - twelve working days in a row.
        const limit = emp.maxConsecutiveWorkDays || state.ctx.config.maxConsecutiveWorkDaysDefault;
        const target = limit + 1;

        const candidates = datesInWeek
          .filter((d) => state.isWorking(emp.id, d))
          .filter((d) => !pinnedKeys.has(`${emp.id}|${d}`))
          .filter((d) => (rescueBudget.get(d) ?? 0) >= offCost(state, emp.id, d))
          .map((d) => {
            const dow = dayOfWeek(d);
            const damage = state.offDamage(emp.id, d);
            const prefersThis = preferred.has(dow);
            const gap = state.daysSincePreviousOff(emp.id, d);
            return {
              date: d,
              damage,
              prefersThis,
              rescuable: damage === 0 || rescuableOff(state, emp.id, d),
              cost:
                // Needing cover is a real cost, but not a veto.
                (damage > 0 ? DAMAGE_COST : 0) +
                (prefersThis ? 0 : PREFERENCE_COST) +
                (emp.avoidWeekendWork && (dow === 0 || dow === 6) ? -WEEKEND_BONUS : 0) +
                // Leaving a run longer than the employee's limit is worse than
                // missing their preferred weekday.
                (gap - 1 > limit ? OVERRUN_COST : 0) +
                Math.abs(gap - target) * SPACING_WEIGHT,
            };
          })
          .filter((c) => c.rescuable)
          .sort((a, b) => a.cost - b.cost || a.date.localeCompare(b.date));

        const pick = candidates[0] ?? null;

        if (!pick) {
          stats.quotaShortWeeks++;
          log.push({
            step: "weekly-off",
            employeeId: emp.id,
            message:
              `${emp.name} could not be given their weekly off in ${week}: on every remaining day ` +
              `they are either the only resource for an operating client process, or the company ` +
              `has no spare cover left that day. Client coverage was prioritised and this is ` +
              `reported as a violation for the manager.`,
          });
          break;
        }

        rescueBudget.set(
          pick.date,
          (rescueBudget.get(pick.date) ?? 0) - offCost(state, emp.id, pick.date),
        );

        if (pick.damage > 0) {
          log.push({
            step: "weekly-off",
            employeeId: emp.id,
            date: pick.date,
            message:
              `${emp.name} is the sole resource for a process operating on ${pick.date}, so their ` +
              `weekly off can only be granted with backup cover. Granted, and handed to the repair ` +
              `phase to staff.`,
          });
        }

        state.setDayType(emp.id, pick.date, "WEEKLY_OFF", "Weekly off");
        have++;
        stats.granted++;
        if (pick.prefersThis) stats.preferenceHits++;
        else stats.preferenceMisses++;
      }
    }
  }

  log.push({
    step: "weekly-off",
    message:
      `Granted ${stats.granted} weekly off day(s). ${stats.preferenceHits} matched the ` +
      `employee's preferred day, ${stats.preferenceMisses} had to be moved for coverage. ` +
      `${stats.quotaShortWeeks} employee-week(s) could not reach quota.`,
  });

  return stats;
}

/**
 * Grant an off day whenever the employee has nothing to do and nobody needs
 * them. Run after the quota pass so statutory offs land on preferred days
 * first; these extra days are additive and never reduce the quota count.
 */
function grantIdleDayOffs(
  state: PlanState,
  pinnedKeys: Set<string>,
  rescueBudget: Map<ISODate, number>,
): number {
  if (!state.ctx.config.grantIdleDaysAsOff) return 0;
  let granted = 0;
  for (const emp of state.sortedEmployees()) {
    // An employee with no standing assignment anywhere this month is bench:
    // they are available by definition, so releasing them for having "nothing
    // on" would defeat the entire purpose of holding a bench.
    if (state.assignedBrandProcesses(emp.id).length === 0) continue;
    for (const date of state.ctx.dates) {
      if (!state.isWorking(emp.id, date)) continue;
      if (pinnedKeys.has(`${emp.id}|${date}`)) continue;
      // Only the desks they actually own on this date count as work.
      const mine = state.assignedBrandProcesses(emp.id, date);
      if (mine.some((bp) => state.operatesOn(bp.id, date))) continue;
      // Someone else's gap might still need this person, so only release them
      // when their absence costs nothing anywhere.
      if (state.offDamage(emp.id, date) > 0) continue;
      // Having nothing of their own to do is exactly what makes this person
      // valuable as cover. Only release them while the day still has surplus
      // rescue capacity; otherwise keep them on shift and available.
      const cost = offCost(state, emp.id, date);
      const budget = rescueBudget.get(date) ?? 0;
      if (budget < cost) continue;
      rescueBudget.set(date, budget - cost);
      state.setDayType(emp.id, date, "WEEKLY_OFF", "Rostered off - no assigned process operating");
      granted++;
    }
  }
  return granted;
}

/**
 * The full cost in rescue capacity of giving this employee `date` off:
 *   - every person-slot of dedicated work their absence leaves uncovered, and
 *   - one more if they held no dedicated desk that day, because releasing them
 *     removes somebody who could have covered for a colleague.
 * The two never double count: an employee with a dedicated desk operating that
 * day is not part of the free pool.
 */
function offCost(state: PlanState, employeeId: string, date: ISODate): number {
  const inPool =
    !state.availability.byEmployee.get(employeeId)?.hardBlocks.has(date) &&
    !state.ownsDedicatedWorkOn(employeeId, date);
  return dedicatedRescueCost(state, employeeId, date) + (inPool ? 1 : 0);
}

/**
 * Rescue slots consumed by the *coverage* side alone: one for every person-slot
 * of dedicated work that would be left uncovered. Non-dedicated work is not
 * counted because somebody already on shift can absorb it within their daily
 * capacity.
 */
function dedicatedRescueCost(state: PlanState, employeeId: string, date: ISODate): number {
  let cost = 0;
  for (const bp of state.assignedBrandProcesses(employeeId, date)) {
    if (!state.operatesOn(bp.id, date)) continue;
    if (!state.requiresDedicatedFor(bp.id)) continue;
    const required = state.requiredFor(bp.id, date);
    const others = state.plannedAvailableOthers(bp.id, date, employeeId).length;
    if (others < required) cost += required - others;
  }
  return cost;
}

/**
 * For each date: how many people could take over somebody else's dedicated
 * desk, less the cover that existing hard blocks (approved leave, comp-offs,
 * contractual offs) already demand.
 */
function buildRescueBudget(state: PlanState): Map<ISODate, number> {
  const budget = new Map<ISODate, number>();
  for (const date of state.ctx.dates) {
    let free = 0;
    for (const emp of state.ctx.employees) {
      if (emp.status !== "ACTIVE") continue;
      if (state.availability.byEmployee.get(emp.id)?.hardBlocks.has(date)) continue;
      if (state.ownsDedicatedWorkOn(emp.id, date)) continue;
      free++;
    }

    let committed = 0;
    for (const bp of state.ctx.brandProcesses) {
      if (!bp.active) continue;
      if (!state.operatesOn(bp.id, date)) continue;
      if (!state.requiresDedicatedFor(bp.id)) continue;
      const required = state.requiredFor(bp.id, date);
      const availableOwners = state.availableAssignedOthers(bp.id, date, "").length;
      if (availableOwners < required) committed += required - availableOwners;
    }

    // The reserve keeps one floating body back for emergencies - but only on a
    // date where there is something to be called out to. On a day when nothing
    // the company serves is open, holding a body in reserve made an off day
    // unaffordable for a one-person operation whose only client was closed.
    const anythingOpen = state.ctx.brandProcesses.some(
      (bp) => bp.active && state.operatesOn(bp.id, date),
    );
    const reserve = anythingOpen ? RESCUE_BUDGET_RESERVE : 0;
    budget.set(date, Math.max(0, free - committed - reserve));
  }
  return budget;
}

/**
 * Could every coverage cell this employee holds on `date` be rescued by
 * somebody else if we gave them the day off? Used to decide whether a weekly
 * off is grantable at all. Checks trained-and-available people, not just
 * standing owners, because backfill is exactly what rescues these days.
 */
function rescuableOff(state: PlanState, employeeId: string, date: ISODate): boolean {
  if (!state.ctx.config.allowSkillPoolBackfill) return false;
  for (const bp of state.assignedBrandProcesses(employeeId)) {
    if (!state.operatesOn(bp.id, date)) continue;
    const required = state.requiredFor(bp.id, date);
    const others = state.availableAssignedOthers(bp.id, date, employeeId).length;
    if (others >= required) continue;

    // Who could really take this over? This runs before assignments are placed,
    // so asking `canTake` here would be far too optimistic: it would count
    // every brand's support owner as free, when each of them will shortly be
    // occupied by their own dedicated desk. Judge it structurally instead.
    const dedicated = state.requiresDedicatedFor(bp.id);
    const skilled = (state.eligibility.skilledIn.get(bp.processId) ?? []).filter(
      (id) =>
        id !== employeeId &&
        !state.availability.byEmployee.get(id)?.hardBlocks.has(date) &&
        !(dedicated && state.ownsDedicatedWorkOn(id, date)),
    );
    if (others + skilled.length < required) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Phase 5 - place assignments
// ---------------------------------------------------------------------------

function placeAssignments(state: PlanState, log: DecisionLogEntry[]): void {
  const shiftById = new Map(state.ctx.shifts.map((s) => [s.id, s]));
  const processById = new Map(state.ctx.processes.map((p) => [p.id, p]));
  let dropped = 0;

  for (const date of state.ctx.dates) {
    for (const emp of state.sortedEmployees()) {
      if (!state.isWorking(emp.id, date)) continue;
      const row = state.get(emp.id, date)!;
      if (row.isManualOverride && row.assignments.length) continue;

      const due = state
        .assignedBrandProcesses(emp.id)
        .filter((bp) => state.operatesOn(bp.id, date));
      if (!due.length) continue;

      // Criticality: a brand-process whose assigned pool is thin, or whose
      // requirement is high, must win the employee's capacity.
      const criticality = (bpId: string) => {
        const pool = (state.eligibility.assignedTo.get(bpId) ?? []).length;
        const required = state.requiredFor(bpId, date);
        const brand = state.ctx.brands.find(
          (b) => b.id === state.bpById.get(bpId)?.brandId,
        );
        const tierBoost = brand?.tier === "ENTERPRISE" ? 2 : brand?.tier === "GROWTH" ? 1 : 0;
        return (pool <= 1 ? 100 : 100 / pool) + required * 10 + tierBoost;
      };

      // One person works one shift per day, so pick the shift that carries the
      // most critical work and cover everything that fits inside it.
      const byShift = new Map<string, typeof due>();
      for (const bp of due) {
        byShift.set(bp.shiftId, [...(byShift.get(bp.shiftId) ?? []), bp]);
      }
      const shiftChoice = [...byShift.entries()]
        .map(([shiftId, bps]) => ({
          shiftId,
          bps,
          weight: bps.reduce((n, bp) => n + criticality(bp.id), 0),
        }))
        .sort((a, b) => b.weight - a.weight || a.shiftId.localeCompare(b.shiftId))[0];

      const ordered = [...shiftChoice.bps].sort(
        (a, b) => criticality(b.id) - criticality(a.id) || a.id.localeCompare(b.id),
      );

      const taken: string[] = [];
      for (const bp of ordered) {
        if (taken.length >= emp.maxDailyAssignments) {
          dropped++;
          continue;
        }
        // Dedicated-agent rule: two processes that both demand undivided
        // attention cannot be run by one person in overlapping windows.
        const needsDedicated =
          bp.requiresDedicatedAgent ??
          processById.get(bp.processId)?.requiresDedicatedAgent ??
          false;
        if (needsDedicated) {
          const clash = taken.some((tid) => {
            const other = state.bpById.get(tid)!;
            const otherDedicated =
              other.requiresDedicatedAgent ??
              processById.get(other.processId)?.requiresDedicatedAgent ??
              false;
            if (!otherDedicated) return false;
            const sa = shiftById.get(bp.shiftId);
            const sb = shiftById.get(other.shiftId);
            return sa && sb ? shiftsOverlap(sa, sb) : false;
          });
          if (clash) {
            dropped++;
            continue;
          }
        }
        if (state.addAssignment(emp.id, date, bp.id, { shiftId: shiftChoice.shiftId })) {
          taken.push(bp.id);
        }
      }

      // Everything outside the chosen shift is left for someone else and will
      // be picked up (or reported) by the repair phase.
      dropped += due.length - shiftChoice.bps.length;
    }
  }

  log.push({
    step: "assign",
    message:
      `Placed work assignments across ${state.ctx.dates.length} days. ` +
      `${dropped} brand-process day(s) could not be taken by their primary owner because of ` +
      `shift, dedication or daily-capacity limits; the repair phase will attempt to cover them.`,
  });
}

// ---------------------------------------------------------------------------
// Phase 6 - repair
// ---------------------------------------------------------------------------

interface Gap {
  brandProcessId: string;
  date: ISODate;
}

function repairCoverage(
  state: PlanState,
  pinnedKeys: Set<string>,
  log: DecisionLogEntry[],
): Gap[] {
  const shiftById = new Map(state.ctx.shifts.map((s) => [s.id, s]));
  let movedOffs = 0;
  let backfilled = 0;

  for (let round = 0; round < MAX_REPAIR_ROUNDS; round++) {
    const gaps = collectGaps(state);
    if (!gaps.length) break;
    let progress = false;

    for (const gap of gaps) {
      let need = state.shortfall(gap.brandProcessId, gap.date);
      if (need <= 0) continue;
      const bp = state.bpById.get(gap.brandProcessId);
      if (!bp) continue;

      // --- 6a: an assigned owner is working but did not take this process
      //         (shift or capacity). Try to fit it in.
      const owners = (state.eligibility.assignedTo.get(bp.id) ?? []).slice().sort();
      for (const empId of owners) {
        if (need <= 0) break;
        if (!state.canTake(empId, gap.date, bp.id)) continue;
        const emp = state.employeeById.get(empId)!;
        if (state.addAssignment(empId, gap.date, bp.id, { shiftId: bp.shiftId })) {
          need--;
          progress = true;
          log.push({
            step: "repair",
            date: gap.date,
            employeeId: empId,
            brandProcessId: bp.id,
            message: `${emp.name} picked up this process on a day they were already working.`,
          });
        }
      }

      // --- 6b: move a movable weekly off belonging to an assigned owner.
      for (const empId of owners) {
        if (need <= 0) break;
        if (!state.isMovableOff(empId, gap.date)) continue;
        if (pinnedKeys.has(`${empId}|${gap.date}`)) continue;
        const emp = state.employeeById.get(empId)!;
        const week = isoWeekKey(gap.date);

        // Find a replacement off day in the same week that costs nothing.
        const replacement = state
          .datesInWeek(week)
          .filter((d) => d !== gap.date)
          .filter((d) => state.isWorking(empId, d))
          .filter((d) => !pinnedKeys.has(`${empId}|${d}`))
          .map((d) => ({ d, damage: state.offDamage(empId, d) }))
          .filter((x) => x.damage === 0)
          .sort((a, b) => a.d.localeCompare(b.d))[0];

        const quota = emp.weeklyOffQuota;
        const offsNow = state.offsInWeek(empId, week).length;
        const canDropWithoutReplacement = offsNow - 1 >= quota;

        if (!replacement && !canDropWithoutReplacement) continue;

        state.setDayType(empId, gap.date, "WORK", "Weekly off moved to protect client coverage");
        if (replacement) {
          state.setDayType(empId, replacement.d, "WEEKLY_OFF", "Weekly off (moved for coverage)");
        }
        state.offDaysMoved++;
        movedOffs++;

        if (state.canTake(empId, gap.date, bp.id) && state.addAssignment(empId, gap.date, bp.id, { shiftId: bp.shiftId })) {
          need--;
          progress = true;
          log.push({
            step: "repair",
            date: gap.date,
            employeeId: empId,
            brandProcessId: bp.id,
            message:
              `Moved ${emp.name}'s weekly off from ${gap.date}` +
              (replacement ? ` to ${replacement.d}` : "") +
              ` because they are the resource this process depends on.`,
          });
        }
      }

      // --- 6c: trained backup from the skill pool, outside their assignment.
      if (need > 0 && state.ctx.config.allowSkillPoolBackfill) {
        const candidates = backupCandidates(state.eligibility, bp)
          .filter((id) => !state.availability.byEmployee.get(id)?.hardBlocks.has(gap.date))
          .map((id) => {
            const emp = state.employeeById.get(id);
            const row = state.get(id, gap.date);
            const working = row?.dayType === "WORK";
            const load = row?.assignments.length ?? 0;
            const cap = emp?.maxDailyAssignments ?? 3;
            const shiftOk = !row?.shiftId || row.shiftId === bp.shiftId;
            const movable = state.isMovableOff(id, gap.date);
            return { id, emp, working, load, cap, shiftOk, movable, monthLoad: state.workDayCount(id) };
          })
          .filter((c) => c.emp != null)
          // A working candidate must be genuinely able to take it (capacity,
          // shift AND the dedicated-agent rule). A candidate on a movable off
          // would arrive with an empty day, so only the shift matters there.
          .filter((c) => (c.working && state.canTake(c.id, gap.date, bp.id)) || c.movable)
          // Spread the burden: least loaded first, then stable by code.
          .sort(
            (a, b) =>
              (a.working ? 0 : 1) - (b.working ? 0 : 1) ||
              a.load - b.load ||
              a.monthLoad - b.monthLoad ||
              (a.emp!.empCode ?? "").localeCompare(b.emp!.empCode ?? ""),
          );

        for (const c of candidates) {
          if (need <= 0) break;
          if (!c.working) {
            const week = isoWeekKey(gap.date);
            const offsNow = state.offsInWeek(c.id, week).length;
            const replacement = state
              .datesInWeek(week)
              .filter((d) => d !== gap.date)
              .filter((d) => state.isWorking(c.id, d))
              .filter((d) => !pinnedKeys.has(`${c.id}|${d}`))
              .map((d) => ({ d, damage: state.offDamage(c.id, d) }))
              .filter((x) => x.damage === 0)
              .sort((a, b) => a.d.localeCompare(b.d))[0];
            if (!replacement && offsNow - 1 < c.emp!.weeklyOffQuota) continue;
            state.setDayType(c.id, gap.date, "WORK", "Called in as trained backup");
            if (replacement) {
              state.setDayType(c.id, replacement.d, "WEEKLY_OFF", "Weekly off (moved for backup cover)");
            }
            state.offDaysMoved++;
            movedOffs++;
          }
          if (!state.canTake(c.id, gap.date, bp.id)) continue;
          if (state.addAssignment(c.id, gap.date, bp.id, { isBackfill: true, shiftId: bp.shiftId })) {
            need--;
            backfilled++;
            progress = true;
            log.push({
              step: "repair",
              date: gap.date,
              employeeId: c.id,
              brandProcessId: bp.id,
              message:
                `${c.emp!.name} covered this process as a trained backup (no standing assignment). ` +
                `Flagged as a deviation for the manager to review.`,
            });
          }
        }
      }
    }

    if (!progress) break;
  }

  const remaining = collectGaps(state);
  log.push({
    step: "repair",
    message:
      `Repair finished: ${movedOffs} off day(s) moved, ${backfilled} backup assignment(s) made, ` +
      `${remaining.length} gap(s) unresolved.`,
  });
  return remaining;
}

function collectGaps(state: PlanState): Gap[] {
  const gaps: Gap[] = [];
  for (const bp of [...state.ctx.brandProcesses].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const date of state.ctx.dates) {
      if (state.shortfall(bp.id, date) > 0) gaps.push({ brandProcessId: bp.id, date });
    }
  }
  // Settle the scarcest cells first. Ordering by assigned-pool size alone was
  // not enough: a cell whose only possible rescuer in the entire company is one
  // specialist must be handled before a cell thirty people could cover, or that
  // specialist gets spent on the easy cell and the scarce one fails.
  return gaps
    .map((g) => ({
      ...g,
      rescuers: state.viableRescuers(g.brandProcessId, g.date).length,
      pool: (state.eligibility.assignedTo.get(g.brandProcessId) ?? []).length,
    }))
    .sort(
      (a, b) =>
        a.rescuers - b.rescuers ||
        a.pool - b.pool ||
        a.date.localeCompare(b.date) ||
        a.brandProcessId.localeCompare(b.brandProcessId),
    )
    .map(({ brandProcessId, date }) => ({ brandProcessId, date }));
}

// ---------------------------------------------------------------------------
// Phase 7 - statistics
// ---------------------------------------------------------------------------

function buildStats(
  state: PlanState,
  demand: { brandProcessId: string; date: ISODate; required: number }[],
  days: RosterDayPlan[],
  offStats: OffStats,
  elapsedMs: number,
): GenerationStats {
  const satisfied = demand.filter(
    (c) => state.coverCount(c.brandProcessId, c.date) >= c.required,
  ).length;

  const counts = { WORK: 0, OFF: 0, LEAVE: 0, HOLIDAY: 0 };
  let totalAssignments = 0;
  let backfill = 0;
  for (const d of days) {
    if (d.dayType === "WORK") counts.WORK++;
    else if (d.dayType === "LEAVE" || d.dayType === "COMP_OFF") counts.LEAVE++;
    else if (d.dayType === "PUBLIC_HOLIDAY") counts.HOLIDAY++;
    else counts.OFF++;
    totalAssignments += d.assignments.length;
    backfill += d.assignments.filter((a) => a.isBackfill).length;
  }

  return {
    employeeCount: state.ctx.employees.length,
    dateCount: state.ctx.dates.length,
    brandProcessCount: state.ctx.brandProcesses.length,
    demandCells: demand.length,
    satisfiedCells: satisfied,
    workDays: counts.WORK,
    offDays: counts.OFF,
    leaveDays: counts.LEAVE,
    holidayDays: counts.HOLIDAY,
    totalAssignments,
    backfillAssignments: backfill,
    offDaysMoved: state.offDaysMoved,
    preferenceViolations: offStats.preferenceMisses,
    softScore: softScore(state),
    elapsedMs,
  };
}

export { weekdayName };
