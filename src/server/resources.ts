import { prisma } from "./db";
import { conflict } from "./http";
import { filters, resource, type Resource } from "./crud";
import * as S from "./schemas";

/**
 * The reference-data REST surface, declared in one place.
 *
 * Each entry says only what is specific to that entity: how to validate it,
 * what to include, how to sort it, which query filters it accepts, and what
 * must be true before it can be deleted. The shared behaviour - envelope,
 * validation errors, audit trail, Prisma error mapping - comes from
 * `crud.ts`.
 *
 * Delete guards matter more than they look. A pod with people in it, a process
 * some brand still buys, or a shift a published roster refers to cannot simply
 * be removed: the honest answer is to explain what is in the way and offer the
 * reversible alternative (deactivate), not to cascade silently through live
 * client data.
 */

const refuse = (message: string) => {
  throw conflict(message);
};

export const resources: Record<string, Resource> = {
  pods: resource({
    entity: "pod",
    label: "Pod",
    delegate: prisma.pod,
    createSchema: S.podCreate,
    updateSchema: S.podUpdate,
    orderBy: { code: "asc" },
    include: {
      podLead: { select: { id: true, name: true, empCode: true } },
      _count: { select: { employees: true, brands: true } },
    },
    where: (p) => filters(p, []),
    beforeDelete: async (row) => {
      const [employees, brands] = await Promise.all([
        prisma.employee.count({ where: { podId: row.id } }),
        prisma.brand.count({ where: { podId: row.id } }),
      ]);
      if (employees || brands) {
        refuse(
          `This pod still holds ${employees} employee(s) and ${brands} brand(s). ` +
            `Move them to another pod first.`,
        );
      }
    },
  }),

  employees: resource({
    entity: "employee",
    label: "Employee",
    delegate: prisma.employee,
    createSchema: S.employeeCreate,
    updateSchema: S.employeeUpdate,
    orderBy: { empCode: "asc" },
    include: {
      pod: { select: { id: true, code: true, name: true } },
      preferredShift: { select: { id: true, code: true, name: true } },
      skills: { include: { process: { select: { id: true, code: true, name: true } } } },
      weeklyOffRules: true,
      assignments: {
        include: {
          brandProcess: {
            include: {
              brand: { select: { id: true, code: true, name: true, tier: true } },
              process: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true } },
            },
          },
        },
      },
    },
    where: (p) => {
      const where = filters(p, ["podId", "status", "role"]);
      const q = p.get("q")?.trim();
      if (q) where.OR = [{ name: { contains: q } }, { empCode: { contains: q } }, { email: { contains: q } }];
      return where;
    },
    describe: (row) => `${row.empCode} ${row.name}`,
    beforeDelete: async (row) => {
      const leads = await prisma.pod.findFirst({ where: { podLeadId: row.id } });
      if (leads) {
        refuse(
          `${row.name} is the pod lead for ${leads.name}. Appoint another lead before ` +
            `removing them, or set their status to Inactive instead - that keeps their ` +
            `history on past rosters.`,
        );
      }
      const onRoster = await prisma.rosterDay.count({
        where: { employeeId: row.id, roster: { status: "PUBLISHED" } },
      });
      if (onRoster) {
        refuse(
          `${row.name} appears on ${onRoster} day(s) of a published roster. Set their ` +
            `status to Inactive instead, so published history stays intact.`,
        );
      }
    },
  }),

  brands: resource({
    entity: "brand",
    label: "Brand",
    delegate: prisma.brand,
    createSchema: S.brandCreate,
    updateSchema: S.brandUpdate,
    orderBy: { code: "asc" },
    include: {
      pod: { select: { id: true, code: true, name: true } },
      brandProcesses: {
        include: {
          process: { select: { id: true, code: true, name: true, requiresDedicatedAgent: true } },
          shift: { select: { id: true, code: true, name: true } },
          coverageOverrides: true,
          assignments: {
            include: { employee: { select: { id: true, name: true, empCode: true, status: true } } },
          },
        },
      },
    },
    where: (p) => filters(p, ["podId", "status", "tier"]),
    beforeDelete: async (row) => {
      const onRoster = await prisma.rosterAssignment.count({
        where: { brandProcess: { brandId: row.id } },
      });
      if (onRoster) {
        refuse(
          `This brand appears on ${onRoster} roster assignment(s). Set its status to ` +
            `Inactive instead - deleting it would remove it from rosters already issued.`,
        );
      }
    },
  }),

  processes: resource({
    entity: "process",
    label: "Process",
    delegate: prisma.process,
    createSchema: S.processCreate,
    updateSchema: S.processUpdate,
    orderBy: { code: "asc" },
    include: { _count: { select: { brandProcesses: true, skills: true } } },
    where: (p) => filters(p, []),
    beforeDelete: async (row) => {
      const used = await prisma.brandProcess.count({ where: { processId: row.id } });
      if (used) refuse(`${used} brand(s) still run this process. Remove those first.`);
    },
  }),

  shifts: resource({
    entity: "shift",
    label: "Shift",
    delegate: prisma.shift,
    createSchema: S.shiftCreate,
    updateSchema: S.shiftUpdate,
    orderBy: { startMinute: "asc" },
    include: { _count: { select: { brandProcesses: true } } },
    where: (p) => filters(p, []),
    beforeDelete: async (row) => {
      const [bp, days] = await Promise.all([
        prisma.brandProcess.count({ where: { shiftId: row.id } }),
        prisma.rosterDay.count({ where: { shiftId: row.id } }),
      ]);
      if (bp || days) {
        refuse(`This shift is used by ${bp} brand process(es) and ${days} rostered day(s).`);
      }
    },
  }),

  "brand-processes": resource({
    entity: "brandProcess",
    label: "Brand process",
    delegate: prisma.brandProcess,
    createSchema: S.brandProcessCreate,
    updateSchema: S.brandProcessUpdate,
    orderBy: [{ brandId: "asc" }, { processId: "asc" }],
    include: {
      brand: { select: { id: true, code: true, name: true, tier: true, podId: true } },
      process: { select: { id: true, code: true, name: true, requiresDedicatedAgent: true } },
      shift: true,
      coverageOverrides: true,
      assignments: {
        include: { employee: { select: { id: true, name: true, empCode: true, status: true } } },
      },
    },
    where: (p) => {
      const where = filters(p, ["brandId", "processId", "calendarType"]);
      const active = p.get("active");
      if (active === "true" || active === "false") where.active = active === "true";
      return where;
    },
    describe: (row) => String(row.id),
    beforeDelete: async (row) => {
      const onRoster = await prisma.rosterAssignment.count({ where: { brandProcessId: row.id } });
      if (onRoster) {
        refuse(
          `This brand process appears on ${onRoster} roster assignment(s). Mark it ` +
            `inactive instead, which stops it being scheduled from now on.`,
        );
      }
    },
  }),

  "coverage-overrides": resource({
    entity: "coverageOverride",
    label: "Coverage override",
    delegate: prisma.coverageOverride,
    createSchema: S.coverageOverrideCreate,
    updateSchema: S.coverageOverrideUpdate,
    orderBy: [{ brandProcessId: "asc" }, { date: "asc" }],
    include: {
      brandProcess: { include: { brand: true, process: true } },
    },
    where: (p) => filters(p, ["brandProcessId"]),
    describe: (row) => `min ${row.minStaff} on ${row.date ?? `weekday ${row.dayOfWeek}`}`,
  }),

  assignments: resource({
    entity: "assignment",
    label: "Assignment",
    delegate: prisma.assignment,
    createSchema: S.assignmentCreate,
    updateSchema: S.assignmentUpdate,
    orderBy: [{ employeeId: "asc" }, { brandProcessId: "asc" }],
    include: {
      employee: { select: { id: true, name: true, empCode: true, podId: true, status: true } },
      brandProcess: {
        include: {
          brand: { select: { id: true, code: true, name: true, tier: true } },
          process: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true } },
        },
      },
    },
    where: (p) => filters(p, ["employeeId", "brandProcessId"]),
    describe: (row) => String(row.id),
    beforeDelete: async (row) => {
      // Removing the only resource for a live brand-process is exactly the
      // situation the tool is meant to catch, so it is allowed but reported.
      const siblings = await prisma.assignment.count({
        where: { brandProcessId: String(row.brandProcessId), id: { not: row.id } },
      });
      if (siblings === 0) {
        const bp = await prisma.brandProcess.findUnique({
          where: { id: String(row.brandProcessId) },
          include: { brand: true, process: true },
        });
        if (bp?.active) {
          refuse(
            `${bp.brand.name} / ${bp.process.name} would be left with nobody assigned. ` +
              `Assign a replacement first, or mark that brand process inactive. ` +
              `(To model the absence instead, record leave or unavailability - that keeps ` +
              `the ownership and lets the roster find backup cover.)`,
          );
        }
      }
    },
  }),

  skills: resource({
    entity: "employeeSkill",
    label: "Skill",
    delegate: prisma.employeeSkill,
    createSchema: S.skillCreate,
    updateSchema: S.skillUpdate,
    orderBy: [{ employeeId: "asc" }, { processId: "asc" }],
    include: {
      employee: { select: { id: true, name: true, empCode: true } },
      process: { select: { id: true, code: true, name: true } },
    },
    where: (p) => filters(p, ["employeeId", "processId"]),
    // Name the people and processes, not the row id: the change history is
    // read by an ops manager, who has no use for a cuid.
    describe: (row) => {
      const employee = row.employee as { name?: string } | undefined;
      const process = row.process as { name?: string } | undefined;
      return employee?.name && process?.name
        ? `${employee.name} - ${process.name}`
        : String(row.id);
    },
  }),

  "weekly-off-rules": resource({
    entity: "weeklyOffRule",
    label: "Weekly-off rule",
    delegate: prisma.weeklyOffRule,
    createSchema: S.weeklyOffRuleCreate,
    updateSchema: S.weeklyOffRuleUpdate,
    orderBy: [{ employeeId: "asc" }, { dayOfWeek: "asc" }],
    include: { employee: { select: { id: true, name: true, empCode: true } } },
    where: (p) => filters(p, ["employeeId", "kind"]),
    describe: (row) => `${row.kind} off on weekday ${row.dayOfWeek}`,
  }),

  holidays: resource({
    entity: "publicHoliday",
    label: "Public holiday",
    delegate: prisma.publicHoliday,
    createSchema: S.holidayCreate,
    updateSchema: S.holidayUpdate,
    orderBy: { date: "asc" },
    where: (p) => {
      const where = filters(p, ["region"]);
      const month = p.get("month");
      if (month) where.date = { startsWith: month };
      const year = p.get("year");
      if (year) where.date = { startsWith: year };
      return where;
    },
    describe: (row) => `${row.date} ${row.name}`,
  }),

  leaves: resource({
    entity: "leaveRequest",
    label: "Leave request",
    delegate: prisma.leaveRequest,
    createSchema: S.leaveCreate,
    updateSchema: S.leaveUpdate,
    orderBy: [{ startDate: "desc" }],
    include: {
      employee: {
        select: { id: true, name: true, empCode: true, podId: true, pod: { select: { name: true } } },
      },
    },
    where: (p) => {
      const where = filters(p, ["employeeId", "status", "type"]);
      const month = p.get("month");
      // Any leave that overlaps the month, not just one that starts in it.
      if (month) {
        const last = `${month}-31`;
        where.AND = [{ startDate: { lte: last } }, { endDate: { gte: `${month}-01` } }];
      }
      return where;
    },
    describe: (row) => `${row.startDate} to ${row.endDate} (${row.type})`,
  }),

  "comp-offs": resource({
    entity: "compOff",
    label: "Comp-off",
    delegate: prisma.compOff,
    createSchema: S.compOffCreate,
    updateSchema: S.compOffUpdate,
    orderBy: [{ earnedOn: "desc" }],
    include: { employee: { select: { id: true, name: true, empCode: true } } },
    where: (p) => filters(p, ["employeeId", "status"]),
    describe: (row) => `earned ${row.earnedOn}, expires ${row.expiresOn}`,
  }),

  availability: resource({
    entity: "availabilityException",
    label: "Availability exception",
    delegate: prisma.availabilityException,
    createSchema: S.availabilityCreate,
    updateSchema: S.availabilityUpdate,
    orderBy: [{ date: "desc" }],
    include: { employee: { select: { id: true, name: true, empCode: true } } },
    where: (p) => {
      const where = filters(p, ["employeeId", "status"]);
      const month = p.get("month");
      if (month) where.date = { startsWith: month };
      return where;
    },
    describe: (row) => `${row.date} ${row.status}`,
  }),
};
