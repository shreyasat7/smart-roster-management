/** Shapes the API returns, as the pages consume them. */

export interface RefBrandProcess {
  id: string;
  brandId: string;
  processId: string;
  shiftId: string;
  calendarType: string;
  customOperatingDays: string;
  minStaffPerDay: number;
  minStaffWeekend: number | null;
  requiresDedicatedAgent: boolean | null;
  active: boolean;
  notes: string | null;
  brand: { id: string; code: string; name: string; tier: string; podId: string };
  process: { id: string; code: string; name: string; requiresDedicatedAgent: boolean };
  shift: { id: string; code: string; name: string };
  _count?: { assignments: number };
}

export interface RefEmployee {
  id: string;
  empCode: string;
  name: string;
  email: string;
  podId: string;
  role: string;
  status: string;
  joinDate: string;
  preferredWeeklyOffs: string;
  weeklyOffQuota: number;
  maxConsecutiveWorkDays: number;
  maxDailyAssignments: number;
  avoidWeekendWork: boolean;
  preferredShiftId: string | null;
}

export interface Reference {
  pods: { id: string; code: string; name: string; description: string | null; podLeadId: string | null; podLead: { id: string; name: string; empCode: string } | null }[];
  employees: RefEmployee[];
  brands: { id: string; code: string; name: string; podId: string; tier: string; status: string; description: string | null }[];
  processes: { id: string; code: string; name: string; description: string | null; requiresDedicatedAgent: boolean }[];
  shifts: { id: string; code: string; name: string; startMinute: number; endMinute: number; crossesMidnight: boolean }[];
  brandProcesses: RefBrandProcess[];
  rosterMonths: string[];
  issueCatalogue: { code: string; severity: string; label: string; rationale: string }[];
  strategies: { key: string; name: string; description: string }[];
  coverageLegend: Record<string, { label: string; description: string }>;
}

export interface Infeasibility {
  code: string;
  severity: "BLOCKING" | "WARNING";
  date: string | null;
  brandProcessId: string | null;
  employeeId: string | null;
  title: string;
  explanation: string;
  suggestions: string[];
  context: Record<string, unknown>;
}

export interface ValidationIssue {
  id?: string;
  severity: "HARD" | "SOFT" | "INFO";
  code: string;
  title: string;
  explanation: string;
  recommendation: string | null;
  date: string | null;
  employeeId: string | null;
  brandProcessId: string | null;
  context?: Record<string, unknown>;
  employee?: { id: string; name: string; empCode: string } | null;
  brandProcess?: {
    id: string;
    brand: { id: string; code: string; name: string; tier: string };
    process: { id: string; code: string; name: string };
  } | null;
}

export interface ValidationSummary {
  byCode: Record<string, number>;
  coveragePct: number;
  demandCells: number;
  satisfiedCells: number;
  checkedDays: number;
  checkedEmployees: number;
}

export interface RosterDayRow {
  id: string;
  employeeId: string;
  date: string;
  dayType: string;
  shiftId: string | null;
  isManualOverride: boolean;
  note: string | null;
  employee: { id: string; name: string; empCode: string; podId: string; role: string };
  shift: { id: string; code: string; name: string } | null;
  assignments: {
    id: string;
    brandProcessId: string;
    isBackfill: boolean;
    isManualOverride: boolean;
    brandProcess: {
      id: string;
      brand: { id: string; code: string; name: string; tier: string; podId: string };
      process: { id: string; code: string; name: string };
    };
  }[];
}

export interface RosterDetail {
  id: string;
  month: string;
  name: string;
  status: string;
  version: number;
  parent: { id: string; version: number } | null;
  revisions: { id: string; version: number; status: string }[];
  feasible: boolean;
  stats: Record<string, number>;
  decisionLog: { step: string; employeeId?: string; date?: string; message: string }[];
  blockers: Infeasibility[];
  warnings: Infeasibility[];
  config: Record<string, unknown>;
  createdBy: string;
  createdAt: string;
  publishedAt: string | null;
  publishedBy: string | null;
  notes: string | null;
  days: RosterDayRow[];
  validation: null | {
    id: string;
    isValid: boolean;
    hardCount: number;
    softCount: number;
    infoCount: number;
    summary: ValidationSummary;
    createdAt: string;
    issues: ValidationIssue[];
  };
}

export interface RosterListItem {
  id: string;
  month: string;
  name: string;
  status: string;
  version: number;
  parentRosterId: string | null;
  feasible: boolean;
  stats: Record<string, number>;
  blockerCount: number;
  warningCount: number;
  createdBy: string;
  createdAt: string;
  publishedAt: string | null;
  publishedBy: string | null;
  notes: string | null;
  dayCount: number;
  revisionCount: number;
  latestValidation: null | {
    id: string;
    isValid: boolean;
    hardCount: number;
    softCount: number;
    infoCount: number;
    summary: ValidationSummary;
    createdAt: string;
  };
}

export interface CoverageCell {
  brandProcessId: string;
  date: string;
  status: "CLOSED" | "GAP" | "AT_RISK" | "MET" | "OVER";
  required: number;
  assigned: number;
  employeeIds: string[];
  backfillCount: number;
  singleResource: boolean;
}

export interface CoverageRow {
  brandProcessId: string;
  brandId: string;
  processId: string;
  brandName: string;
  processName: string;
  podId: string;
  calendarType: string;
  poolSize: number;
  cells: CoverageCell[];
  operatingDays: number;
  gapDays: number;
  atRiskDays: number;
  coveragePct: number;
}

export interface CoverageMatrix {
  rosterId: string;
  month: string;
  status: string;
  dates: string[];
  rows: CoverageRow[];
  legend: Record<string, { label: string; description: string }>;
  totals: {
    demandCells: number;
    satisfiedCells: number;
    gapCells: number;
    atRiskCells: number;
    coveragePct: number;
    brandProcessesWithGaps: number;
    singleResourceCount: number;
  };
}

export interface EmployeeFairness {
  employeeId: string;
  name: string;
  empCode: string;
  podId: string;
  workDays: number;
  offDays: number;
  leaveDays: number;
  holidayDays: number;
  assignmentCount: number;
  distinctBrandProcesses: number;
  weekendWorkDays: number;
  longestRun: number;
  consecutiveBreached: boolean;
  preferredOffGranted: number;
  preferredOffMissed: number;
  weeksBelowQuota: number;
  backfillDays: number;
  utilisationPct: number;
}

export interface FairnessReport {
  rosterId: string;
  month: string;
  employees: EmployeeFairness[];
  team: {
    meanWorkDays: number;
    minWorkDays: number;
    maxWorkDays: number;
    spreadWorkDays: number;
    meanWeekendDays: number;
    giniWorkDays: number;
    preferenceSatisfactionPct: number;
    employeesOverConsecutiveLimit: number;
    employeesBelowOffQuota: number;
  };
}

export interface BackupCandidate {
  employeeId: string;
  empCode: string;
  name: string;
  podId: string;
  score: number;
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
  rosterId: string;
  brandProcessId: string;
  brandName: string;
  processName: string;
  date: string;
  required: number;
  currentlyAssigned: number;
  shortfall: number;
  candidates: BackupCandidate[];
  blocked: BackupCandidate[];
  headline: string;
}

export interface BlastCell {
  brandProcessId: string;
  brandName: string;
  processName: string;
  brandTier: string;
  date: string;
  required: number;
  remaining: number;
  severity: "CRITICAL" | "DEGRADED" | "ABSORBED";
  rescueCandidateIds: string[];
  explanation: string;
}

export interface BlastRadiusReport {
  rosterId: string;
  month: string;
  employeeId: string;
  employeeName: string;
  dates: string[];
  affectedBrandIds: string[];
  affectedBrandNames: string[];
  affectedProcessNames: string[];
  cells: BlastCell[];
  summary: {
    totalAffectedCells: number;
    critical: number;
    degraded: number;
    absorbed: number;
    brandsAtRisk: number;
    enterpriseBrandsAtRisk: number;
    safe: boolean;
  };
  headline: string;
}
