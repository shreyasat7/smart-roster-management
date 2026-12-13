/**
 * Stable issue codes.
 *
 * Codes are part of the contract between the engine, the API and the UI, so
 * they never change meaning. HARD issues block publishing; SOFT issues are
 * quality signals; INFO issues are risks worth a manager's attention even on a
 * perfectly valid roster.
 */

import type { Severity } from "../types";

export interface CodeMeta {
  code: string;
  severity: Severity;
  label: string;
  /** What the rule protects, in operations language. */
  rationale: string;
}

export const HARD_CODES = {
  H01_LEAVE_CONFLICT: "H01_LEAVE_CONFLICT",
  H02_UNAVAILABLE: "H02_UNAVAILABLE",
  H03_NOT_ELIGIBLE: "H03_NOT_ELIGIBLE",
  H04_DOUBLE_BOOKING: "H04_DOUBLE_BOOKING",
  H05_CAPACITY_EXCEEDED: "H05_CAPACITY_EXCEEDED",
  H06_COVERAGE_SHORTFALL: "H06_COVERAGE_SHORTFALL",
  H07_NON_OPERATING_DAY: "H07_NON_OPERATING_DAY",
  H08_SHIFT_MISMATCH: "H08_SHIFT_MISMATCH",
  H09_WEEKLY_OFF_QUOTA: "H09_WEEKLY_OFF_QUOTA",
  H10_MISSING_DAY_RECORD: "H10_MISSING_DAY_RECORD",
  H11_INACTIVE_EMPLOYEE: "H11_INACTIVE_EMPLOYEE",
  H12_WORK_ON_OFF_DAY: "H12_WORK_ON_OFF_DAY",
} as const;

export const SOFT_CODES = {
  S01_PREFERRED_OFF_VIOLATED: "S01_PREFERRED_OFF_VIOLATED",
  S02_WORKLOAD_IMBALANCE: "S02_WORKLOAD_IMBALANCE",
  S03_CONSECUTIVE_DAYS: "S03_CONSECUTIVE_DAYS",
  S04_WEEKEND_IMBALANCE: "S04_WEEKEND_IMBALANCE",
  S05_OVER_CAPACITY_UTILISATION: "S05_OVER_CAPACITY_UTILISATION",
} as const;

export const INFO_CODES = {
  I01_SINGLE_POINT_OF_FAILURE: "I01_SINGLE_POINT_OF_FAILURE",
  I02_BACKFILL_USED: "I02_BACKFILL_USED",
  I03_MANUAL_OVERRIDE: "I03_MANUAL_OVERRIDE",
  I04_OFF_DAY_MOVED: "I04_OFF_DAY_MOVED",
} as const;

export const CODE_CATALOGUE: CodeMeta[] = [
  {
    code: HARD_CODES.H01_LEAVE_CONFLICT,
    severity: "HARD",
    label: "Scheduled on approved leave",
    rationale: "An approved leave is a commitment to the employee and cannot be overridden by the roster.",
  },
  {
    code: HARD_CODES.H02_UNAVAILABLE,
    severity: "HARD",
    label: "Scheduled while unavailable",
    rationale: "The employee is explicitly marked unavailable on this date.",
  },
  {
    code: HARD_CODES.H03_NOT_ELIGIBLE,
    severity: "HARD",
    label: "Not eligible for this process",
    rationale:
      "Being assigned to a brand does not imply eligibility for every process of that brand; eligibility is configured per brand-process.",
  },
  {
    code: HARD_CODES.H04_DOUBLE_BOOKING,
    severity: "HARD",
    label: "Double booked",
    rationale: "Two processes needing undivided attention cannot overlap for one person.",
  },
  {
    code: HARD_CODES.H05_CAPACITY_EXCEEDED,
    severity: "HARD",
    label: "Daily capacity exceeded",
    rationale: "Nobody can run more brand-processes in a day than their configured capacity.",
  },
  {
    code: HARD_CODES.H06_COVERAGE_SHORTFALL,
    severity: "HARD",
    label: "Client coverage shortfall",
    rationale: "A brand-process is operating with fewer staff than the client requires.",
  },
  {
    code: HARD_CODES.H07_NON_OPERATING_DAY,
    severity: "HARD",
    label: "Work on a non-operating day",
    rationale: "Staffing a closed calendar wastes capacity that another client needs.",
  },
  {
    code: HARD_CODES.H08_SHIFT_MISMATCH,
    severity: "HARD",
    label: "Shift mismatch",
    rationale: "The employee's rostered shift does not cover the window this process requires.",
  },
  {
    code: HARD_CODES.H09_WEEKLY_OFF_QUOTA,
    severity: "HARD",
    label: "Weekly off quota not met",
    rationale: "Every employee is entitled to a minimum number of off days per week.",
  },
  {
    code: HARD_CODES.H10_MISSING_DAY_RECORD,
    severity: "HARD",
    label: "Missing roster day",
    rationale: "Every active employee must have a disposition for every day of the month.",
  },
  {
    code: HARD_CODES.H11_INACTIVE_EMPLOYEE,
    severity: "HARD",
    label: "Inactive employee scheduled",
    rationale: "An inactive employee record must never appear as working.",
  },
  {
    code: HARD_CODES.H12_WORK_ON_OFF_DAY,
    severity: "HARD",
    label: "Assignments on a non-working day",
    rationale: "A day marked off, on leave or on holiday must carry no work assignments.",
  },
  {
    code: SOFT_CODES.S01_PREFERRED_OFF_VIOLATED,
    severity: "SOFT",
    label: "Preferred weekly off not granted",
    rationale: "Preferences are honoured where client coverage allows.",
  },
  {
    code: SOFT_CODES.S02_WORKLOAD_IMBALANCE,
    severity: "SOFT",
    label: "Workload imbalance",
    rationale: "Work should be spread evenly across the eligible team.",
  },
  {
    code: SOFT_CODES.S03_CONSECUTIVE_DAYS,
    severity: "SOFT",
    label: "Too many consecutive working days",
    rationale: "Long unbroken runs drive burnout and attrition.",
  },
  {
    code: SOFT_CODES.S04_WEEKEND_IMBALANCE,
    severity: "SOFT",
    label: "Weekend duty imbalance",
    rationale: "Weekend work should rotate rather than fall on the same people.",
  },
  {
    code: SOFT_CODES.S05_OVER_CAPACITY_UTILISATION,
    severity: "SOFT",
    label: "Sustained full capacity",
    rationale: "An employee at maximum daily load all month has no slack for incidents.",
  },
  {
    code: INFO_CODES.I01_SINGLE_POINT_OF_FAILURE,
    severity: "INFO",
    label: "Single point of failure",
    rationale: "One employee is the only resource for a client process.",
  },
  {
    code: INFO_CODES.I02_BACKFILL_USED,
    severity: "INFO",
    label: "Backup cover used",
    rationale: "Somebody covered outside their standing assignment to protect coverage.",
  },
  {
    code: INFO_CODES.I03_MANUAL_OVERRIDE,
    severity: "INFO",
    label: "Manual override present",
    rationale: "A manager's edit is in force and was preserved by the engine.",
  },
  {
    code: INFO_CODES.I04_OFF_DAY_MOVED,
    severity: "INFO",
    label: "Weekly off moved",
    rationale: "A preferred off day was moved to protect client coverage.",
  },
];

export const CODE_META = new Map(CODE_CATALOGUE.map((c) => [c.code, c]));
