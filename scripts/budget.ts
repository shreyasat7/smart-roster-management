import { buildAvailabilityIndex } from "../src/core/availability";
import { buildEligibilityIndex } from "../src/core/eligibility";
import { buildHolidayIndex, isOperatingDay, requiredStaff } from "../src/core/operatingCalendar";
import { PlanState } from "../src/core/engine/planState";
import { loadSchedulingContext } from "../src/server/loadContext";
import { prisma } from "../src/server/db";

async function main() {
  const ctx = await loadSchedulingContext("2026-03");
  const holidays = buildHolidayIndex(ctx.publicHolidays);
  const availability = buildAvailabilityIndex(ctx.employees, ctx.dates, ctx.weeklyOffRules, ctx.leaveRequests, ctx.compOffs, ctx.availabilityExceptions);
  const eligibility = buildEligibilityIndex(ctx.assignments, ctx.skills, ctx.brandProcesses, ctx.dates[0], ctx.dates.at(-1)!);
  const st = new PlanState({ ctx, holidays, availability, eligibility });
  st.initialise();

  for (const date of ["2026-03-21", "2026-03-22", "2026-03-15"]) {
    let free = 0; const freeNames: string[] = [];
    for (const e of ctx.employees) {
      if (availability.byEmployee.get(e.id)?.hardBlocks.has(date)) continue;
      if (st.ownsDedicatedWorkOn(e.id, date)) continue;
      free++; freeNames.push(e.name);
    }
    let dedicatedDemand = 0, committed = 0;
    for (const bp of ctx.brandProcesses) {
      if (!isOperatingDay(bp, date, holidays)) continue;
      if (!st.requiresDedicatedFor(bp.id)) continue;
      const req = requiredStaff(bp, date, ctx.coverageOverrides);
      dedicatedDemand += req;
      const avail = (eligibility.assignedTo.get(bp.id) ?? []).filter(id => !availability.byEmployee.get(id)?.hardBlocks.has(date)).length;
      if (avail < req) committed += req - avail;
    }
    console.log(`${date}: dedicated demand=${dedicatedDemand}, owners-short(committed)=${committed}, structurally-free=${free}, budget=${Math.max(0,free-committed)}`);
    console.log(`   free: ${freeNames.join(", ")}`);
  }
}
main().catch(console.error).finally(() => prisma.$disconnect());
