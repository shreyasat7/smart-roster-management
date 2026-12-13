/**
 * Maps database rows onto the pure-TS `SchedulingContext` the engine consumes.
 *
 * This is the only place where persistence meets the domain. The engine, the
 * validator and the analytics never import Prisma, so they can be unit tested
 * against hand-written fixtures and cannot be broken by a schema change
 * without this file failing to compile first.
 */

import { monthDates, monthEnd, monthStart, parseDayList } from "@/core/calendar";
import {
  DEFAULT_ENGINE_CONFIG,
  type CalendarType,
  type DayOfWeek,
  type EmployeeRole,
  type EngineConfig,
  type EntityStatus,
  type ISOMonth,
  type LeaveStatus,
  type LeaveType,
  type RosterSnapshot,
  type SchedulingContext,
  type WeeklyOffKind,
} from "@/core/types";
import { prisma } from "./db";

export async function loadEngineConfig(): Promise<EngineConfig> {
  const row = await prisma.ruleConfig.findUnique({ where: { id: "singleton" } });
  if (!row) return { ...DEFAULT_ENGINE_CONFIG };
  return {
    weeklyOffQuotaDefault: row.weeklyOffQuotaDefault,
    maxConsecutiveWorkDaysDefault: row.maxConsecutiveWorkDaysDefault,
    maxDailyAssignmentsDefault: row.maxDailyAssignmentsDefault,
    enforceWeeklyOffQuota: row.enforceWeeklyOffQuota,
    allowSkillPoolBackfill: row.allowSkillPoolBackfill,
    grantIdleDaysAsOff: row.grantIdleDaysAsOff,
    weightFairness: row.weightFairness,
    weightPreference: row.weightPreference,
    weightConsecutive: row.weightConsecutive,
    weightWeekend: row.weightWeekend,
  };
}

/**
 * Builds the context for one month. Leave and comp-off rows are filtered to
 * those that can touch the month, which keeps the payload small as history
 * accumulates.
 */
export async function loadSchedulingContext(month: ISOMonth): Promise<SchedulingContext> {
  const from = monthStart(month);
  const to = monthEnd(month);

  const [
    config,
    pods,
    employees,
    brands,
    processes,
    brandProcesses,
    shifts,
    assignments,
    skills,
    weeklyOffRules,
    coverageOverrides,
    publicHolidays,
    leaveRequests,
    compOffs,
    availabilityExceptions,
  ] = await Promise.all([
    loadEngineConfig(),
    prisma.pod.findMany({ orderBy: { code: "asc" } }),
    prisma.employee.findMany({ orderBy: { empCode: "asc" } }),
    prisma.brand.findMany({ orderBy: { name: "asc" } }),
    prisma.process.findMany({ orderBy: { code: "asc" } }),
    prisma.brandProcess.findMany({ orderBy: { id: "asc" } }),
    prisma.shift.findMany({ orderBy: { code: "asc" } }),
    prisma.assignment.findMany({ orderBy: [{ brandProcessId: "asc" }, { employeeId: "asc" }] }),
    prisma.employeeSkill.findMany({ orderBy: [{ processId: "asc" }, { employeeId: "asc" }] }),
    prisma.weeklyOffRule.findMany({ orderBy: [{ employeeId: "asc" }, { dayOfWeek: "asc" }] }),
    prisma.coverageOverride.findMany({ orderBy: { id: "asc" } }),
    prisma.publicHoliday.findMany({ orderBy: { date: "asc" } }),
    prisma.leaveRequest.findMany({
      where: { startDate: { lte: to }, endDate: { gte: from } },
      orderBy: { startDate: "asc" },
    }),
    prisma.compOff.findMany({ orderBy: { earnedOn: "asc" } }),
    prisma.availabilityException.findMany({
      where: { date: { gte: from, lte: to } },
      orderBy: { date: "asc" },
    }),
  ]);

  return {
    month,
    dates: monthDates(month),
    config,
    pods: pods.map((p) => ({ id: p.id, code: p.code, name: p.name, podLeadId: p.podLeadId })),
    employees: employees.map((e) => ({
      id: e.id,
      empCode: e.empCode,
      name: e.name,
      podId: e.podId,
      role: e.role as EmployeeRole,
      status: e.status as EntityStatus,
      joinDate: e.joinDate,
      maxDailyAssignments: e.maxDailyAssignments,
      maxConsecutiveWorkDays: e.maxConsecutiveWorkDays,
      weeklyOffQuota: e.weeklyOffQuota,
      preferredWeeklyOffs: parseDayList(e.preferredWeeklyOffs),
      preferredShiftId: e.preferredShiftId,
      avoidWeekendWork: e.avoidWeekendWork,
    })),
    brands: brands.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      podId: b.podId,
      tier: b.tier as "ENTERPRISE" | "GROWTH" | "STARTER",
      status: b.status as "ACTIVE" | "PAUSED",
    })),
    processes: processes.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      requiresDedicatedAgent: p.requiresDedicatedAgent,
    })),
    brandProcesses: brandProcesses.map((bp) => ({
      id: bp.id,
      brandId: bp.brandId,
      processId: bp.processId,
      shiftId: bp.shiftId,
      calendarType: bp.calendarType as CalendarType,
      customOperatingDays: parseDayList(bp.customOperatingDays),
      minStaffPerDay: bp.minStaffPerDay,
      minStaffWeekend: bp.minStaffWeekend,
      requiresDedicatedAgent: bp.requiresDedicatedAgent,
      active: bp.active,
    })),
    shifts: shifts.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      startMinute: s.startMinute,
      endMinute: s.endMinute,
      crossesMidnight: s.crossesMidnight,
    })),
    assignments: assignments.map((a) => ({
      id: a.id,
      employeeId: a.employeeId,
      brandProcessId: a.brandProcessId,
      isPrimary: a.isPrimary,
      effectiveFrom: a.effectiveFrom,
      effectiveTo: a.effectiveTo,
    })),
    skills: skills.map((s) => ({
      employeeId: s.employeeId,
      processId: s.processId,
      level: s.level,
    })),
    weeklyOffRules: weeklyOffRules.map((r) => ({
      employeeId: r.employeeId,
      dayOfWeek: r.dayOfWeek as DayOfWeek,
      kind: r.kind as WeeklyOffKind,
    })),
    coverageOverrides: coverageOverrides.map((o) => ({
      id: o.id,
      brandProcessId: o.brandProcessId,
      dayOfWeek: (o.dayOfWeek ?? null) as DayOfWeek | null,
      date: o.date,
      minStaff: o.minStaff,
      note: o.note,
    })),
    publicHolidays: publicHolidays.map((h) => ({
      date: h.date,
      name: h.name,
      isOptional: h.isOptional,
    })),
    leaveRequests: leaveRequests.map((l) => ({
      id: l.id,
      employeeId: l.employeeId,
      startDate: l.startDate,
      endDate: l.endDate,
      type: l.type as LeaveType,
      status: l.status as LeaveStatus,
      reason: l.reason,
    })),
    compOffs: compOffs.map((c) => ({
      id: c.id,
      employeeId: c.employeeId,
      earnedOn: c.earnedOn,
      expiresOn: c.expiresOn,
      consumedOn: c.consumedOn,
      status: c.status as "AVAILABLE" | "CONSUMED" | "EXPIRED",
    })),
    availabilityExceptions: availabilityExceptions.map((a) => ({
      id: a.id,
      employeeId: a.employeeId,
      date: a.date,
      status: a.status as "UNAVAILABLE" | "AVAILABLE_OVERRIDE",
      reason: a.reason,
    })),
  };
}

/** Reads a persisted roster back into the snapshot shape the validator wants. */
export async function loadRosterSnapshot(rosterId: string): Promise<RosterSnapshot | null> {
  const roster = await prisma.roster.findUnique({
    where: { id: rosterId },
    include: { days: { include: { assignments: true } } },
  });
  if (!roster) return null;
  return {
    month: roster.month,
    days: roster.days
      .map((d) => ({
        employeeId: d.employeeId,
        date: d.date,
        dayType: d.dayType as RosterSnapshot["days"][number]["dayType"],
        shiftId: d.shiftId,
        assignments: d.assignments
          .map((a) => ({
            brandProcessId: a.brandProcessId,
            isBackfill: a.isBackfill,
            isManualOverride: a.isManualOverride,
          }))
          .sort((a, b) => a.brandProcessId.localeCompare(b.brandProcessId)),
        isManualOverride: d.isManualOverride,
        note: d.note,
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.employeeId.localeCompare(b.employeeId)),
  };
}
