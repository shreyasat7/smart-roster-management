/**
 * Core domain types.
 *
 * This module is deliberately free of any database, framework or React
 * dependency. The scheduling engine, the validation layer and the analytics
 * all operate on these plain structures, which means every one of them can be
 * unit tested with hand-written fixtures and none of them can accidentally
 * depend on persistence behaviour.
 */

/** A civil calendar date, `YYYY-MM-DD`. Never a timestamp. */
export type ISODate = string;
/** A calendar month, `YYYY-MM`. */
export type ISOMonth = string;
/** 0 = Sunday ... 6 = Saturday. */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type EmployeeRole = "AGENT" | "POD_LEAD" | "OPS_MANAGER";
export type EntityStatus = "ACTIVE" | "INACTIVE";

export type CalendarType =
  /** Runs every single day, public holidays included. */
  | "ALL_DAYS_365"
  /** Runs every day of the week but closes on public holidays. */
  | "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS"
  /** Closed on Sundays and on public holidays. */
  | "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF"
  /** Mon-Fri, closed on public holidays. */
  | "WEEKDAYS_ONLY"
  /** Explicit list of operating weekdays, closed on public holidays. */
  | "CUSTOM";

export type DayType =
  | "WORK"
  | "WEEKLY_OFF"
  | "PUBLIC_HOLIDAY"
  | "LEAVE"
  | "COMP_OFF"
  | "UNAVAILABLE";

export const NON_WORKING_DAY_TYPES: DayType[] = [
  "WEEKLY_OFF",
  "PUBLIC_HOLIDAY",
  "LEAVE",
  "COMP_OFF",
  "UNAVAILABLE",
];

export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type LeaveType = "PLANNED" | "SICK" | "COMP_OFF" | "UNPAID" | "EMERGENCY";
export type WeeklyOffKind = "FIXED" | "PREFERRED";
export type Severity = "HARD" | "SOFT" | "INFO";

// ---------------------------------------------------------------------------
// Organisation
// ---------------------------------------------------------------------------

export interface Pod {
  id: string;
  code: string;
  name: string;
  podLeadId: string | null;
}

export interface Employee {
  id: string;
  empCode: string;
  name: string;
  podId: string;
  role: EmployeeRole;
  status: EntityStatus;
  joinDate: ISODate;
  /** Hard cap on distinct brand-processes covered in a single day. */
  maxDailyAssignments: number;
  /** Soft cap on consecutive working days. */
  maxConsecutiveWorkDays: number;
  /** Hard minimum number of off days per calendar week. */
  weeklyOffQuota: number;
  /** Soft: the weekdays this employee would like off. */
  preferredWeeklyOffs: DayOfWeek[];
  preferredShiftId: string | null;
  avoidWeekendWork: boolean;
}

export interface Brand {
  id: string;
  code: string;
  name: string;
  podId: string;
  tier: "ENTERPRISE" | "GROWTH" | "STARTER";
  status: "ACTIVE" | "PAUSED";
}

export interface Process {
  id: string;
  code: string;
  name: string;
  requiresDedicatedAgent: boolean;
}

export interface Shift {
  id: string;
  code: string;
  name: string;
  startMinute: number;
  endMinute: number;
  crossesMidnight: boolean;
}

export interface BrandProcess {
  id: string;
  brandId: string;
  processId: string;
  shiftId: string;
  calendarType: CalendarType;
  customOperatingDays: DayOfWeek[];
  minStaffPerDay: number;
  minStaffWeekend: number | null;
  requiresDedicatedAgent: boolean | null;
  active: boolean;
}

export interface CoverageOverride {
  id: string;
  brandProcessId: string;
  dayOfWeek: DayOfWeek | null;
  date: ISODate | null;
  minStaff: number;
  note?: string | null;
}

export interface EmployeeSkill {
  employeeId: string;
  processId: string;
  level: number;
}

export interface Assignment {
  id: string;
  employeeId: string;
  brandProcessId: string;
  isPrimary: boolean;
  effectiveFrom: ISODate;
  effectiveTo: ISODate | null;
}

export interface WeeklyOffRule {
  employeeId: string;
  dayOfWeek: DayOfWeek;
  kind: WeeklyOffKind;
}

export interface PublicHoliday {
  date: ISODate;
  name: string;
  isOptional: boolean;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  startDate: ISODate;
  endDate: ISODate;
  type: LeaveType;
  status: LeaveStatus;
  reason?: string | null;
}

export interface CompOff {
  id: string;
  employeeId: string;
  earnedOn: ISODate;
  expiresOn: ISODate;
  consumedOn: ISODate | null;
  status: "AVAILABLE" | "CONSUMED" | "EXPIRED";
}

export interface AvailabilityException {
  id: string;
  employeeId: string;
  date: ISODate;
  status: "UNAVAILABLE" | "AVAILABLE_OVERRIDE";
  reason?: string | null;
}

// ---------------------------------------------------------------------------
// Engine configuration
// ---------------------------------------------------------------------------

export interface EngineConfig {
  weeklyOffQuotaDefault: number;
  maxConsecutiveWorkDaysDefault: number;
  maxDailyAssignmentsDefault: number;
  /** When true, a week with fewer offs than quota is a HARD violation. */
  enforceWeeklyOffQuota: boolean;
  /**
   * When true the engine may pull a skilled-but-unassigned employee in to
   * rescue a coverage gap. The assignment is marked `isBackfill` and reported
   * as an INFO deviation so the manager always sees it.
   */
  allowSkillPoolBackfill: boolean;
  /**
   * When an employee has no assigned brand-process operating on a given day
   * and nobody needs them for cover, roster them off rather than showing an
   * idle working day. Matches how a real ops team treats a weekday-only
   * account's agent at the weekend.
   */
  grantIdleDaysAsOff: boolean;
  weightFairness: number;
  weightPreference: number;
  weightConsecutive: number;
  weightWeekend: number;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  weeklyOffQuotaDefault: 1,
  maxConsecutiveWorkDaysDefault: 6,
  maxDailyAssignmentsDefault: 3,
  enforceWeeklyOffQuota: true,
  allowSkillPoolBackfill: true,
  grantIdleDaysAsOff: true,
  weightFairness: 40,
  weightPreference: 25,
  weightConsecutive: 20,
  weightWeekend: 15,
};

// ---------------------------------------------------------------------------
// The scheduling context: everything the engine is allowed to know
// ---------------------------------------------------------------------------

export interface SchedulingContext {
  month: ISOMonth;
  /** Every date in the month, ascending. */
  dates: ISODate[];
  config: EngineConfig;
  pods: Pod[];
  employees: Employee[];
  brands: Brand[];
  processes: Process[];
  brandProcesses: BrandProcess[];
  shifts: Shift[];
  assignments: Assignment[];
  skills: EmployeeSkill[];
  weeklyOffRules: WeeklyOffRule[];
  coverageOverrides: CoverageOverride[];
  publicHolidays: PublicHoliday[];
  leaveRequests: LeaveRequest[];
  compOffs: CompOff[];
  availabilityExceptions: AvailabilityException[];
}

// ---------------------------------------------------------------------------
// Engine output
// ---------------------------------------------------------------------------

export interface PlannedAssignment {
  brandProcessId: string;
  /** Employee is covering outside their standing assignment. */
  isBackfill: boolean;
  isManualOverride?: boolean;
}

export interface RosterDayPlan {
  employeeId: string;
  date: ISODate;
  dayType: DayType;
  shiftId: string | null;
  assignments: PlannedAssignment[];
  isManualOverride: boolean;
  note?: string | null;
}

export interface Infeasibility {
  code: string;
  /**
   * BLOCKING means no valid roster exists for this cell and the month cannot
   * be published as asked. WARNING means the requirement is satisfiable but
   * only by deviating from something - covering a sole owner's weekly off with
   * a trained backup, for instance. Keeping the two apart matters: a manager
   * who is shown fifteen "infeasibilities" on a roster that is in fact
   * publishable stops reading them.
   */
  severity: "BLOCKING" | "WARNING";
  date: ISODate | null;
  brandProcessId: string | null;
  employeeId: string | null;
  title: string;
  explanation: string;
  /** Ordered, most useful first. */
  suggestions: string[];
  context: Record<string, unknown>;
}

export interface DecisionLogEntry {
  step: string;
  date?: ISODate;
  employeeId?: string;
  brandProcessId?: string;
  message: string;
}

export interface GenerationStats {
  employeeCount: number;
  dateCount: number;
  brandProcessCount: number;
  /** Total (brand-process, date) cells that required coverage. */
  demandCells: number;
  /** Cells whose minimum staffing was met. */
  satisfiedCells: number;
  workDays: number;
  offDays: number;
  leaveDays: number;
  holidayDays: number;
  totalAssignments: number;
  backfillAssignments: number;
  offDaysMoved: number;
  preferenceViolations: number;
  softScore: number;
  elapsedMs: number;
}

export interface GeneratedRoster {
  month: ISOMonth;
  feasible: boolean;
  days: RosterDayPlan[];
  infeasibilities: Infeasibility[];
  decisionLog: DecisionLogEntry[];
  stats: GenerationStats;
  config: EngineConfig;
}

// ---------------------------------------------------------------------------
// Validation output
// ---------------------------------------------------------------------------

export interface ValidationIssue {
  severity: Severity;
  code: string;
  title: string;
  explanation: string;
  recommendation: string | null;
  date: ISODate | null;
  employeeId: string | null;
  brandProcessId: string | null;
  context: Record<string, unknown>;
}

export interface ValidationResult {
  isValid: boolean;
  hardCount: number;
  softCount: number;
  infoCount: number;
  issues: ValidationIssue[];
  summary: {
    byCode: Record<string, number>;
    coveragePct: number;
    demandCells: number;
    satisfiedCells: number;
    checkedDays: number;
    checkedEmployees: number;
  };
}

/** The shape the validator consumes - a roster, however it was produced. */
export interface RosterSnapshot {
  month: ISOMonth;
  days: RosterDayPlan[];
}
