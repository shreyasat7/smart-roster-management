/**
 * Who may legitimately cover a given brand-process.
 *
 * Two distinct notions, and the difference matters operationally:
 *
 *   ASSIGNED  There is an active `Assignment` row linking the employee to that
 *             exact brand-process. This is the only basis on which the engine
 *             rosters someone in the normal course of events.
 *
 *   SKILLED   The employee holds the generic process skill but has no standing
 *             assignment to that brand. They are a *backup candidate*. They are
 *             only used when `allowSkillPoolBackfill` is on and a gap would
 *             otherwise occur, and the resulting assignment is flagged.
 *
 * This is the structural answer to "an employee assigned to a brand must not
 * automatically be eligible for every process of that brand": eligibility is
 * keyed on the brand-process pair, never on the brand.
 */

import { isWithin } from "./calendar";
import type { Assignment, BrandProcess, EmployeeSkill, ISODate } from "./types";

export interface EligibilityIndex {
  /** brandProcessId -> employeeIds with an active standing assignment. */
  assignedTo: Map<string, string[]>;
  /** employeeId -> brandProcessIds they are assigned to. */
  assignmentsOf: Map<string, string[]>;
  /** processId -> employeeIds holding the generic skill. */
  skilledIn: Map<string, string[]>;
  /** `${employeeId}:${brandProcessId}` -> the assignment row. */
  assignmentByPair: Map<string, Assignment>;
}

export function buildEligibilityIndex(
  assignments: Assignment[],
  skills: EmployeeSkill[],
  brandProcesses: BrandProcess[],
  monthStart: ISODate,
  monthEnd: ISODate,
): EligibilityIndex {
  const assignedTo = new Map<string, string[]>();
  const assignmentsOf = new Map<string, string[]>();
  const skilledIn = new Map<string, string[]>();
  const assignmentByPair = new Map<string, Assignment>();

  for (const bp of brandProcesses) if (!assignedTo.has(bp.id)) assignedTo.set(bp.id, []);

  // Sorted so the index - and therefore every downstream decision - is stable.
  const sorted = [...assignments].sort(
    (a, b) =>
      a.brandProcessId.localeCompare(b.brandProcessId) ||
      a.employeeId.localeCompare(b.employeeId),
  );

  for (const a of sorted) {
    // Active at any point during the month.
    const overlaps =
      isWithin(monthStart, a.effectiveFrom, a.effectiveTo) ||
      isWithin(monthEnd, a.effectiveFrom, a.effectiveTo) ||
      (a.effectiveFrom >= monthStart && a.effectiveFrom <= monthEnd);
    if (!overlaps) continue;

    const list = assignedTo.get(a.brandProcessId);
    if (!list) continue; // assignment to an unknown/inactive brand-process
    list.push(a.employeeId);

    const owned = assignmentsOf.get(a.employeeId) ?? [];
    owned.push(a.brandProcessId);
    assignmentsOf.set(a.employeeId, owned);

    assignmentByPair.set(`${a.employeeId}:${a.brandProcessId}`, a);
  }

  for (const s of [...skills].sort(
    (a, b) => a.processId.localeCompare(b.processId) || a.employeeId.localeCompare(b.employeeId),
  )) {
    const list = skilledIn.get(s.processId) ?? [];
    list.push(s.employeeId);
    skilledIn.set(s.processId, list);
  }

  return { assignedTo, assignmentsOf, skilledIn, assignmentByPair };
}

/** Is this assignment active on this specific date? */
export function isAssignmentActiveOn(
  index: EligibilityIndex,
  employeeId: string,
  brandProcessId: string,
  date: ISODate,
): boolean {
  const a = index.assignmentByPair.get(`${employeeId}:${brandProcessId}`);
  if (!a) return false;
  return isWithin(date, a.effectiveFrom, a.effectiveTo);
}

export function assignedEmployees(index: EligibilityIndex, brandProcessId: string): string[] {
  return index.assignedTo.get(brandProcessId) ?? [];
}

/**
 * Backup candidates: hold the process skill, are not already assigned to this
 * brand-process. Used by the recommendation engine and by backfill repair.
 */
export function backupCandidates(
  index: EligibilityIndex,
  bp: BrandProcess,
): string[] {
  const already = new Set(assignedEmployees(index, bp.id));
  return (index.skilledIn.get(bp.processId) ?? []).filter((e) => !already.has(e));
}

/** How many distinct brand-processes is this employee responsible for? */
export function assignmentLoad(index: EligibilityIndex, employeeId: string): number {
  return (index.assignmentsOf.get(employeeId) ?? []).length;
}

/**
 * A brand-process is a single point of failure when exactly one employee is
 * assigned to it. These are the cells that make the whole roster fragile and
 * they are reported as risks even when the roster is perfectly valid.
 */
export function singleResourceBrandProcesses(
  index: EligibilityIndex,
  brandProcesses: BrandProcess[],
): BrandProcess[] {
  return brandProcesses.filter((bp) => assignedEmployees(index, bp.id).length === 1);
}
