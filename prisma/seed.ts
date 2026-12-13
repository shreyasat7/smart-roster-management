/**
 * Seed script. Idempotent: wipes the operational tables and rebuilds them from
 * `seed-data.ts`, then prints a verification summary so a reviewer can confirm
 * the dataset matches what the brief asks for.
 *
 *   npm run db:seed
 */

import { PrismaClient } from "@prisma/client";
import {
  ASSIGNMENT_ROWS,
  AVAILABILITY_EXCEPTIONS,
  BRANDS,
  BRAND_PROCESSES,
  COMP_OFFS,
  COVERAGE_OVERRIDES,
  EMPLOYEES,
  LEAVE_REQUESTS,
  PODS,
  PROCESSES,
  PUBLIC_HOLIDAYS,
  SHIFTS,
  SKILLS,
  WEEKLY_OFF_RULES,
} from "./seed-data";

const prisma = new PrismaClient();

async function wipe() {
  // Order matters: children before parents.
  await prisma.validationIssue.deleteMany();
  await prisma.validationRun.deleteMany();
  await prisma.rosterAssignment.deleteMany();
  await prisma.rosterDay.deleteMany();
  await prisma.scenario.deleteMany();
  await prisma.roster.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.availabilityException.deleteMany();
  await prisma.compOff.deleteMany();
  await prisma.leaveRequest.deleteMany();
  await prisma.weeklyOffRule.deleteMany();
  await prisma.coverageOverride.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.employeeSkill.deleteMany();
  await prisma.brandProcess.deleteMany();
  await prisma.brand.deleteMany();
  await prisma.process.deleteMany();
  await prisma.publicHoliday.deleteMany();
  // Break the Pod <-> Employee cycle before deleting either side.
  await prisma.pod.updateMany({ data: { podLeadId: null } });
  await prisma.employee.deleteMany();
  await prisma.pod.deleteMany();
  await prisma.shift.deleteMany();
  await prisma.ruleConfig.deleteMany();
}

async function main() {
  console.log("Seeding Smart Roster database ...");
  await wipe();

  await prisma.ruleConfig.create({ data: { id: "singleton" } });

  for (const s of SHIFTS) await prisma.shift.create({ data: s });
  for (const p of PROCESSES) await prisma.process.create({ data: p });

  // Pods first without their lead, because the lead is an employee that does
  // not exist yet.
  for (const pod of PODS) {
    await prisma.pod.create({
      data: { id: pod.id, code: pod.code, name: pod.name, podLeadId: null },
    });
  }

  for (const e of EMPLOYEES) {
    await prisma.employee.create({
      data: {
        id: e.id,
        empCode: e.empCode,
        name: e.name,
        email: e.email,
        podId: e.podId,
        role: e.role ?? "AGENT",
        status: "ACTIVE",
        joinDate: "2024-04-01",
        maxDailyAssignments: e.maxDailyAssignments ?? 3,
        maxConsecutiveWorkDays: e.maxConsecutiveWorkDays ?? 6,
        weeklyOffQuota: e.weeklyOffQuota ?? 1,
        preferredWeeklyOffs: e.preferredWeeklyOffs ?? "0",
        preferredShiftId: e.preferredShiftId ?? null,
        avoidWeekendWork: e.avoidWeekendWork ?? false,
        notes: e.notes ?? null,
      },
    });
  }

  // Now attach pod leads.
  for (const pod of PODS) {
    if (!pod.podLeadId) continue;
    await prisma.pod.update({ where: { id: pod.id }, data: { podLeadId: pod.podLeadId } });
  }

  for (const b of BRANDS) {
    await prisma.brand.create({
      data: {
        id: b.id,
        code: b.code,
        name: b.name,
        podId: b.podId,
        tier: b.tier,
        status: "ACTIVE",
        description: b.description,
      },
    });
  }

  for (const bp of BRAND_PROCESSES) {
    await prisma.brandProcess.create({
      data: {
        id: bp.id,
        brandId: bp.brandId,
        processId: bp.processId,
        shiftId: bp.shiftId,
        calendarType: bp.calendarType,
        customOperatingDays: bp.customOperatingDays ?? "1,2,3,4,5",
        minStaffPerDay: bp.minStaffPerDay ?? 1,
        minStaffWeekend: bp.minStaffWeekend ?? null,
        requiresDedicatedAgent: bp.requiresDedicatedAgent ?? null,
        active: true,
        notes: bp.notes ?? null,
      },
    });
  }

  for (const [employeeId, list] of Object.entries(SKILLS)) {
    for (const s of list) {
      await prisma.employeeSkill.create({
        data: { employeeId, processId: s.process, level: s.level },
      });
    }
  }

  let assignmentCount = 0;
  for (const row of ASSIGNMENT_ROWS) {
    await prisma.assignment.create({
      data: {
        employeeId: row.employeeId,
        brandProcessId: row.brandProcessId,
        isPrimary: true,
        effectiveFrom: "2024-04-01",
        effectiveTo: null,
      },
    });
    assignmentCount++;
  }

  for (const r of WEEKLY_OFF_RULES) {
    await prisma.weeklyOffRule.create({ data: r });
  }

  for (const h of PUBLIC_HOLIDAYS) {
    await prisma.publicHoliday.create({ data: { ...h, region: "IN" } });
  }

  for (const l of LEAVE_REQUESTS) await prisma.leaveRequest.create({ data: l });
  for (const c of COMP_OFFS) await prisma.compOff.create({ data: c });
  for (const a of AVAILABILITY_EXCEPTIONS) await prisma.availabilityException.create({ data: a });
  for (const o of COVERAGE_OVERRIDES) await prisma.coverageOverride.create({ data: o });

  await prisma.auditLog.create({
    data: {
      actor: "system",
      action: "SEED",
      entityType: "Database",
      summary: `Seeded ${EMPLOYEES.length} employees, ${BRANDS.length} brands, ${BRAND_PROCESSES.length} brand-processes and ${assignmentCount} assignments.`,
    },
  });

  await verify(assignmentCount);
}

async function verify(assignmentCount: number) {
  // Count employees per brand, so the single-resource ratio can be asserted.
  const brandEmployeeCount = new Map<string, Set<string>>();
  for (const row of ASSIGNMENT_ROWS) {
    const bp = BRAND_PROCESSES.find((x) => x.id === row.brandProcessId);
    if (!bp) throw new Error(`Assignment references unknown brand-process ${row.brandProcessId}`);
    const set = brandEmployeeCount.get(bp.brandId) ?? new Set<string>();
    set.add(row.employeeId);
    brandEmployeeCount.set(bp.brandId, set);
  }

  const single = [...brandEmployeeCount.entries()].filter(([, s]) => s.size === 1);
  const multi = [...brandEmployeeCount.entries()].filter(([, s]) => s.size > 1);
  const oversizedMulti = multi.filter(([, s]) => s.size > 4);
  const unassignedBrands = BRANDS.filter((b) => !brandEmployeeCount.has(b.id));

  // Every employee must have at least one assignment, or the dataset is padded.
  const assigned = new Set(ASSIGNMENT_ROWS.map((r) => r.employeeId));
  const idle = EMPLOYEES.filter((e) => !assigned.has(e.id) && e.podId !== "pod-float");
  const bench = EMPLOYEES.filter((e) => e.podId === "pod-float");
  const benchWithAssignment = bench.filter((e) => assigned.has(e.id));

  // Every brand-process must have at least one owner.
  const ownedBps = new Set(ASSIGNMENT_ROWS.map((r) => r.brandProcessId));
  const orphanBps = BRAND_PROCESSES.filter((bp) => !ownedBps.has(bp.id));

  // Employees serving more than one brand.
  const brandsByEmployee = new Map<string, Set<string>>();
  for (const row of ASSIGNMENT_ROWS) {
    const bp = BRAND_PROCESSES.find((x) => x.id === row.brandProcessId);
    if (!bp) continue;
    const set = brandsByEmployee.get(row.employeeId) ?? new Set<string>();
    set.add(bp.brandId);
    brandsByEmployee.set(row.employeeId, set);
  }
  const multiBrandEmployees = [...brandsByEmployee.entries()].filter(([, s]) => s.size > 1);

  const calendarMix = new Map<string, number>();
  for (const bp of BRAND_PROCESSES) {
    calendarMix.set(bp.calendarType, (calendarMix.get(bp.calendarType) ?? 0) + 1);
  }

  const sharedProcessBps = BRAND_PROCESSES.filter(
    (bp) => ASSIGNMENT_ROWS.filter((r) => r.brandProcessId === bp.id).length > 1,
  );

  const pct = Math.round((single.length / BRANDS.length) * 1000) / 10;

  console.log("\n--- Seed verification -------------------------------------");
  console.log(`Pods                      ${PODS.length}`);
  console.log(`Employees                 ${EMPLOYEES.length}`);
  console.log(`  pod leads               ${EMPLOYEES.filter((e) => e.role === "POD_LEAD").length}`);
  console.log(`  with no assignment      ${idle.length}${idle.length ? " <-- " + idle.map((e) => e.name).join(", ") : ""}`);
  console.log(`  shared services bench   ${bench.length} (no standing assignment, by design)`);
  console.log(`Brands                    ${BRANDS.length}`);
  console.log(`  single-resource         ${single.length} (${pct}%)`);
  console.log(`  multi-resource          ${multi.length} (${multi.map(([b, s]) => `${BRANDS.find((x) => x.id === b)?.code}:${s.size}`).join(", ")})`);
  console.log(`  with no resource        ${unassignedBrands.length}`);
  console.log(`Processes                 ${PROCESSES.length}`);
  console.log(`Brand-processes           ${BRAND_PROCESSES.length}`);
  console.log(`  shared by 2+ employees  ${sharedProcessBps.length} (${sharedProcessBps.map((b) => b.id).join(", ")})`);
  console.log(`  with no owner           ${orphanBps.length}${orphanBps.length ? " <-- " + orphanBps.map((b) => b.id).join(", ") : ""}`);
  console.log(`Assignments               ${assignmentCount}`);
  console.log(`Employees on 2+ brands    ${multiBrandEmployees.length}`);
  console.log(`Calendar mix              ${[...calendarMix.entries()].map(([k, v]) => `${k}=${v}`).join(", ")}`);
  console.log(`Weekly-off rules          ${WEEKLY_OFF_RULES.length} (${WEEKLY_OFF_RULES.filter((r) => r.kind === "FIXED").length} contractual)`);
  console.log(`Public holidays           ${PUBLIC_HOLIDAYS.length}`);
  console.log(`Leave requests            ${LEAVE_REQUESTS.length} (${LEAVE_REQUESTS.filter((l) => l.status === "APPROVED").length} approved, ${LEAVE_REQUESTS.filter((l) => l.status === "PENDING").length} pending)`);
  console.log(`Comp-offs                 ${COMP_OFFS.length}`);
  console.log(`Coverage overrides        ${COVERAGE_OVERRIDES.length}`);
  console.log("-----------------------------------------------------------\n");

  const problems: string[] = [];
  if (idle.length) problems.push(`${idle.length} client-facing employee(s) have no assignment`);
  if (!bench.length) problems.push("no shared services bench - dedicated processes would have no possible backup");
  if (benchWithAssignment.length) problems.push(`${benchWithAssignment.length} bench member(s) hold a standing assignment`);
  if (orphanBps.length) problems.push(`${orphanBps.length} brand-process(es) have no owner`);
  if (unassignedBrands.length) problems.push(`${unassignedBrands.length} brand(s) have no resource`);
  if (pct < 70 || pct > 90) problems.push(`single-resource ratio ${pct}% is outside the 70-90% band`);
  if (!sharedProcessBps.length) problems.push("no process is shared by multiple employees");
  if (multiBrandEmployees.length < 3) problems.push("fewer than 3 employees work across multiple brands");
  if (calendarMix.size < 5) problems.push("not all five calendar types are represented");
  if (oversizedMulti.length) problems.push(`${oversizedMulti.length} multi-resource brand(s) have more than 4 employees`);

  if (problems.length) {
    console.error("Seed verification FAILED:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
  } else {
    console.log("Seed verification passed.");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
