/**
 * Mutable working state for the generator.
 *
 * Kept separate from the generation policy so that the "what is currently
 * planned / who currently covers what" bookkeeping is in one place and cannot
 * drift out of sync. Every mutation goes through this class.
 */

import { dayTypeForBlock, type AvailabilityIndex } from "../availability";
import { isoWeekKey } from "../calendar";
import { isAssignmentActiveOn, type EligibilityIndex } from "../eligibility";
import {
  dedicationClash,
  isOperatingDay,
  requiredStaff,
  type HolidayIndex,
} from "../operatingCalendar";
import type {
  BrandProcess,
  DayType,
  Employee,
  ISODate,
  RosterDayPlan,
  SchedulingContext,
} from "../types";

export const OFF_DAY_TYPES: DayType[] = [
  "WEEKLY_OFF",
  "PUBLIC_HOLIDAY",
  "LEAVE",
  "COMP_OFF",
  "UNAVAILABLE",
];

export class PlanState {
  readonly ctx: SchedulingContext;
  readonly holidays: HolidayIndex;
  readonly availability: AvailabilityIndex;
  readonly eligibility: EligibilityIndex;

  readonly employeeById: Map<string, Employee>;
  readonly bpById: Map<string, BrandProcess>;

  /** `${employeeId}|${date}` -> plan */
  private readonly plan = new Map<string, RosterDayPlan>();
  /** `${brandProcessId}|${date}` -> covering employee ids */
  private readonly coverage = new Map<string, Set<string>>();
  /** brandProcessId -> dates it operates (set) */
  readonly operatingDates = new Map<string, Set<ISODate>>();
  /** `${brandProcessId}|${date}` -> required staff */
  readonly requirement = new Map<string, number>();

  offDaysMoved = 0;
  backfillCount = 0;

  private readonly processById: Map<string, { requiresDedicatedAgent: boolean }>;
  private readonly shiftById: Map<
    string,
    { startMinute: number; endMinute: number; crossesMidnight: boolean }
  >;

  constructor(args: {
    ctx: SchedulingContext;
    holidays: HolidayIndex;
    availability: AvailabilityIndex;
    eligibility: EligibilityIndex;
  }) {
    this.ctx = args.ctx;
    this.holidays = args.holidays;
    this.availability = args.availability;
    this.eligibility = args.eligibility;
    this.employeeById = new Map(args.ctx.employees.map((e) => [e.id, e]));
    this.bpById = new Map(args.ctx.brandProcesses.map((b) => [b.id, b]));
    this.processById = new Map(
      args.ctx.processes.map((p) => [p.id, { requiresDedicatedAgent: p.requiresDedicatedAgent }]),
    );
    this.shiftById = new Map(
      args.ctx.shifts.map((s) => [
        s.id,
        { startMinute: s.startMinute, endMinute: s.endMinute, crossesMidnight: s.crossesMidnight },
      ]),
    );

    for (const bp of args.ctx.brandProcesses) {
      const set = new Set<ISODate>();
      for (const d of args.ctx.dates) {
        if (isOperatingDay(bp, d, this.holidays)) {
          set.add(d);
          this.requirement.set(
            `${bp.id}|${d}`,
            requiredStaff(bp, d, args.ctx.coverageOverrides),
          );
        }
      }
      this.operatingDates.set(bp.id, set);
    }
  }

  // ---------------------------------------------------------------- keys
  private k(employeeId: string, date: ISODate) {
    return `${employeeId}|${date}`;
  }
  private ck(brandProcessId: string, date: ISODate) {
    return `${brandProcessId}|${date}`;
  }

  // ---------------------------------------------------------------- init
  /** Seed one plan row per employee per date, honouring hard blocks. */
  initialise(): void {
    for (const emp of this.sortedEmployees()) {
      for (const date of this.ctx.dates) {
        const block = this.availability.byEmployee.get(emp.id)?.hardBlocks.get(date);
        if (block) {
          this.plan.set(this.k(emp.id, date), {
            employeeId: emp.id,
            date,
            dayType: dayTypeForBlock(block.reason),
            shiftId: null,
            assignments: [],
            isManualOverride: false,
            note: block.detail,
          });
        } else {
          this.plan.set(this.k(emp.id, date), {
            employeeId: emp.id,
            date,
            dayType: "WORK",
            shiftId: null,
            assignments: [],
            isManualOverride: false,
            note: null,
          });
        }
      }
    }
  }

  sortedEmployees(): Employee[] {
    return [...this.ctx.employees].sort((a, b) => a.empCode.localeCompare(b.empCode));
  }

  // ---------------------------------------------------------------- reads
  get(employeeId: string, date: ISODate): RosterDayPlan | undefined {
    return this.plan.get(this.k(employeeId, date));
  }

  allDays(): RosterDayPlan[] {
    return [...this.plan.values()].sort(
      (a, b) => a.date.localeCompare(b.date) || a.employeeId.localeCompare(b.employeeId),
    );
  }

  isWorking(employeeId: string, date: ISODate): boolean {
    return this.get(employeeId, date)?.dayType === "WORK";
  }

  isOff(employeeId: string, date: ISODate): boolean {
    const t = this.get(employeeId, date)?.dayType;
    return t != null && t !== "WORK";
  }

  /** Can this off day be moved by the engine? Leave and fixed offs cannot. */
  isMovableOff(employeeId: string, date: ISODate): boolean {
    const row = this.get(employeeId, date);
    if (!row || row.dayType !== "WEEKLY_OFF") return false;
    if (row.isManualOverride) return false;
    const av = this.availability.byEmployee.get(employeeId);
    if (!av) return false;
    // A hard block of any kind (including a contractual fixed off) is immovable.
    return !av.hardBlocks.has(date);
  }

  requiredFor(brandProcessId: string, date: ISODate): number {
    return this.requirement.get(this.ck(brandProcessId, date)) ?? 0;
  }

  operatesOn(brandProcessId: string, date: ISODate): boolean {
    return this.operatingDates.get(brandProcessId)?.has(date) ?? false;
  }

  coveringEmployees(brandProcessId: string, date: ISODate): string[] {
    return [...(this.coverage.get(this.ck(brandProcessId, date)) ?? [])].sort();
  }

  coverCount(brandProcessId: string, date: ISODate): number {
    return this.coverage.get(this.ck(brandProcessId, date))?.size ?? 0;
  }

  shortfall(brandProcessId: string, date: ISODate): number {
    if (!this.operatesOn(brandProcessId, date)) return 0;
    return Math.max(0, this.requiredFor(brandProcessId, date) - this.coverCount(brandProcessId, date));
  }

  /** Brand-processes the employee holds a standing assignment for. */
  /**
   * The client processes this employee owns. Pass `date` wherever one is in
   * scope: an assignment carries effective dates, so somebody transferred onto
   * a desk on the 20th does not own it on the 3rd. Omitting the date gives the
   * month-level view, which is only right for questions that are themselves
   * about the whole month.
   */
  assignedBrandProcesses(employeeId: string, date?: ISODate): BrandProcess[] {
    return (this.eligibility.assignmentsOf.get(employeeId) ?? [])
      .filter((id) => date == null || isAssignmentActiveOn(this.eligibility, employeeId, id, date))
      .map((id) => this.bpById.get(id))
      .filter((b): b is BrandProcess => b != null && b.active)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * Can this employee take on this brand-process on this date without breaking
   * a hard constraint? Checks day type, duplication, daily capacity, shift
   * compatibility and the dedicated-agent rule. Both the assignment phase and
   * the repair phase go through this, so they cannot disagree - the earlier
   * version of the repair phase skipped the dedication check and silently
   * re-created double bookings the assignment phase had correctly avoided.
   */
  canTake(employeeId: string, date: ISODate, brandProcessId: string): boolean {
    const row = this.get(employeeId, date);
    const bp = this.bpById.get(brandProcessId);
    const emp = this.employeeById.get(employeeId);
    if (!row || !bp || !emp) return false;
    if (row.dayType !== "WORK") return false;
    if (row.assignments.some((a) => a.brandProcessId === brandProcessId)) return false;
    if (row.assignments.length >= emp.maxDailyAssignments) return false;
    if (row.shiftId && row.shiftId !== bp.shiftId) return false;
    const held = row.assignments
      .map((a) => this.bpById.get(a.brandProcessId))
      .filter((b): b is BrandProcess => b != null);
    if (dedicationClash(bp, held, this.processById, this.shiftById)) return false;
    return true;
  }

  /** The brand-processes this employee would hold if they were working `date`. */
  wouldHoldOn(employeeId: string, date: ISODate): BrandProcess[] {
    const row = this.get(employeeId, date);
    if (!row) return [];
    return row.assignments
      .map((a) => this.bpById.get(a.brandProcessId))
      .filter((b): b is BrandProcess => b != null);
  }

  /**
   * Does this employee own a dedicated brand-process that operates on `date`?
   * If so they will be occupied by it, so they cannot be counted on to cover
   * somebody else's dedicated process that day. This is derived from standing
   * assignments and calendars alone, which is what makes it usable *before*
   * assignments have been placed.
   */
  ownsDedicatedWorkOn(employeeId: string, date: ISODate): boolean {
    for (const bp of this.assignedBrandProcesses(employeeId, date)) {
      if (!this.operatesOn(bp.id, date)) continue;
      if (this.requiresDedicatedFor(bp.id)) return true;
    }
    return false;
  }

  requiresDedicatedFor(brandProcessId: string): boolean {
    const bp = this.bpById.get(brandProcessId);
    if (!bp) return false;
    return (
      bp.requiresDedicatedAgent ??
      this.processById.get(bp.processId)?.requiresDedicatedAgent ??
      false
    );
  }

  /**
   * Everyone who could plausibly cover this cell on this date: standing owners
   * and trained backups who are not hard-blocked and would not be double
   * booked. Used to repair the scarcest cells first - a cell with one possible
   * rescuer in the whole company must be settled before one with thirty, or
   * the single rescuer gets spent on the easy cell.
   */
  viableRescuers(brandProcessId: string, date: ISODate): string[] {
    const bp = this.bpById.get(brandProcessId);
    if (!bp) return [];
    const dedicated = this.requiresDedicatedFor(brandProcessId);
    const pool = new Set<string>([
      ...(this.eligibility.assignedTo.get(brandProcessId) ?? []),
      ...(this.ctx.config.allowSkillPoolBackfill
        ? (this.eligibility.skilledIn.get(bp.processId) ?? [])
        : []),
    ]);
    const out: string[] = [];
    for (const id of [...pool].sort()) {
      if (this.availability.byEmployee.get(id)?.hardBlocks.has(date)) continue;
      if (dedicated && this.ownsDedicatedWorkOn(id, date)) {
        // Only usable if this *is* the cell they own.
        if (!(this.eligibility.assignedTo.get(brandProcessId) ?? []).includes(id)) continue;
      }
      out.push(id);
    }
    return out;
  }

  dedicationBlocks(brandProcessId: string, held: BrandProcess[]): boolean {
    const bp = this.bpById.get(brandProcessId);
    if (!bp) return false;
    return dedicationClash(bp, held, this.processById, this.shiftById);
  }

  // ---------------------------------------------------------------- writes
  setDayType(employeeId: string, date: ISODate, dayType: DayType, note?: string | null): void {
    const row = this.get(employeeId, date);
    if (!row) return;
    if (dayType !== "WORK") this.clearAssignments(employeeId, date);
    row.dayType = dayType;
    if (note !== undefined) row.note = note;
    if (dayType !== "WORK") row.shiftId = null;
  }

  addAssignment(
    employeeId: string,
    date: ISODate,
    brandProcessId: string,
    opts: { isBackfill?: boolean; shiftId?: string } = {},
  ): boolean {
    const row = this.get(employeeId, date);
    if (!row || row.dayType !== "WORK") return false;
    if (row.assignments.some((a) => a.brandProcessId === brandProcessId)) return false;
    row.assignments.push({ brandProcessId, isBackfill: opts.isBackfill ?? false });
    row.assignments.sort((a, b) => a.brandProcessId.localeCompare(b.brandProcessId));
    if (opts.shiftId) row.shiftId = opts.shiftId;
    else if (!row.shiftId) row.shiftId = this.bpById.get(brandProcessId)?.shiftId ?? null;

    const key = this.ck(brandProcessId, date);
    const set = this.coverage.get(key) ?? new Set<string>();
    set.add(employeeId);
    this.coverage.set(key, set);
    if (opts.isBackfill) this.backfillCount++;
    return true;
  }

  clearAssignments(employeeId: string, date: ISODate): void {
    const row = this.get(employeeId, date);
    if (!row) return;
    for (const a of row.assignments) {
      this.coverage.get(this.ck(a.brandProcessId, date))?.delete(employeeId);
    }
    row.assignments = [];
    row.shiftId = null;
  }

  // ---------------------------------------------------------------- analysis
  /**
   * How many *other* employees with a standing assignment could cover this
   * brand-process on this date, ignoring current plan choices but respecting
   * hard blocks. Used to decide whether an off day is safe to grant.
   */
  availableAssignedOthers(brandProcessId: string, date: ISODate, excludeEmployeeId: string): string[] {
    const pool = this.eligibility.assignedTo.get(brandProcessId) ?? [];
    return pool
      .filter((id) => id !== excludeEmployeeId)
      // An assignment that has not started yet, or has ended, is not cover.
      .filter((id) => isAssignmentActiveOn(this.eligibility, id, brandProcessId, date))
      .filter((id) => !this.availability.byEmployee.get(id)?.hardBlocks.has(date))
      .sort();
  }

  /**
   * As `availableAssignedOthers`, but also excludes colleagues the plan has
   * *already* given the day off. This distinction matters: deciding each
   * employee's weekly off against hard blocks alone let the engine hand the
   * same day off to two of the three owners of a process needing two people,
   * because each decision could not see the other.
   */
  plannedAvailableOthers(brandProcessId: string, date: ISODate, excludeEmployeeId: string): string[] {
    return this.availableAssignedOthers(brandProcessId, date, excludeEmployeeId).filter((id) =>
      this.isWorking(id, date),
    );
  }

  /**
   * Coverage damage caused by taking `employeeId` off on `date`: the total
   * number of person-slots that would be left unfilled across every
   * brand-process they serve, given everything already decided. Zero means the
   * off day is safe.
   */
  offDamage(employeeId: string, date: ISODate): number {
    let damage = 0;
    const counted = new Set<string>();

    // Work they are *actually* holding today, backup cover included. Leaving
    // this out let the repair phase move somebody's off onto a day where they
    // were the backup keeping another client covered, which simply relocated
    // the gap instead of closing it.
    const row = this.get(employeeId, date);
    for (const a of row?.assignments ?? []) {
      counted.add(a.brandProcessId);
      const required = this.requiredFor(a.brandProcessId, date);
      const after = this.coverCount(a.brandProcessId, date) - 1;
      if (after < required) damage += required - after;
    }

    // Standing assignments that operate today. Before the assignment phase has
    // run there is no coverage to inspect, so fall back to who else could do it.
    for (const bp of this.assignedBrandProcesses(employeeId, date)) {
      if (counted.has(bp.id)) continue;
      if (!this.operatesOn(bp.id, date)) continue;
      const required = this.requiredFor(bp.id, date);
      const others = this.plannedAvailableOthers(bp.id, date, employeeId).length;
      if (others < required) damage += required - others;
    }
    return damage;
  }

  /** Off days already granted to the employee in the ISO week containing `date`. */
  offsInWeek(employeeId: string, weekKey: string): ISODate[] {
    return this.ctx.dates
      .filter((d) => isoWeekKey(d) === weekKey)
      .filter((d) => this.isOff(employeeId, d));
  }

  datesInWeek(weekKey: string): ISODate[] {
    return this.ctx.dates.filter((d) => isoWeekKey(d) === weekKey);
  }

  weekKeys(): string[] {
    return [...new Set(this.ctx.dates.map((d) => isoWeekKey(d)))].sort();
  }

  /** Longest run of consecutive working days for an employee within the month. */
  longestWorkRun(employeeId: string): number {
    let best = 0;
    let run = 0;
    for (const d of this.ctx.dates) {
      if (this.isWorking(employeeId, d)) {
        run++;
        best = Math.max(best, run);
      } else {
        run = 0;
      }
    }
    return best;
  }

  /**
   * Days since this employee's previous off day, looking back from `date`
   * (counting from the start of the month when they have had none yet).
   * Spacing offs about `maxConsecutiveWorkDays + 1` apart is what actually
   * keeps runs short; measuring the run that *currently* ends at a date is
   * useless during the off-granting pass, because at that point every day is
   * still provisionally a working day and every candidate looks identical.
   */
  daysSincePreviousOff(employeeId: string, date: ISODate): number {
    const idx = this.ctx.dates.indexOf(date);
    if (idx < 0) return 0;
    for (let i = idx - 1; i >= 0; i--) {
      if (this.isOff(employeeId, this.ctx.dates[i])) return idx - i;
    }
    return idx + 1;
  }

  /** Consecutive working days ending at (and including) `date`. */
  runEndingAt(employeeId: string, date: ISODate): number {
    const idx = this.ctx.dates.indexOf(date);
    if (idx < 0) return 0;
    let run = 0;
    for (let i = idx; i >= 0; i--) {
      if (this.isWorking(employeeId, this.ctx.dates[i])) run++;
      else break;
    }
    return run;
  }

  workDayCount(employeeId: string): number {
    return this.ctx.dates.filter((d) => this.isWorking(employeeId, d)).length;
  }

  assignmentCount(employeeId: string): number {
    return this.ctx.dates.reduce(
      (n, d) => n + (this.get(employeeId, d)?.assignments.length ?? 0),
      0,
    );
  }
}
