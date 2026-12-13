import { prisma } from "@/server/db";
import { handler, ok } from "@/server/http";
import { CODE_CATALOGUE } from "@/core/validation/codes";
import { STRATEGIES } from "@/core/analytics/compare";
import { COVERAGE_STATUS_META } from "@/core/analytics/coverage";

/**
 * Everything the UI needs to render dropdowns, labels and legends, in one
 * request. Saves each page from firing six list calls just to turn an id into
 * a name.
 */
export const GET = handler(async () => {
  const [pods, employees, brands, processes, shifts, brandProcesses, months] = await Promise.all([
    prisma.pod.findMany({
      orderBy: { code: "asc" },
      include: { podLead: { select: { id: true, name: true, empCode: true } } },
    }),
    prisma.employee.findMany({
      orderBy: { empCode: "asc" },
      select: {
        id: true, empCode: true, name: true, podId: true, role: true, status: true,
        preferredWeeklyOffs: true, weeklyOffQuota: true, maxConsecutiveWorkDays: true,
        maxDailyAssignments: true, avoidWeekendWork: true, joinDate: true,
        preferredShiftId: true, email: true,
      },
    }),
    prisma.brand.findMany({ orderBy: { code: "asc" } }),
    prisma.process.findMany({ orderBy: { code: "asc" } }),
    prisma.shift.findMany({ orderBy: { startMinute: "asc" } }),
    prisma.brandProcess.findMany({
      orderBy: [{ brandId: "asc" }, { processId: "asc" }],
      include: {
        brand: { select: { id: true, code: true, name: true, tier: true, podId: true } },
        process: { select: { id: true, code: true, name: true, requiresDedicatedAgent: true } },
        shift: { select: { id: true, code: true, name: true } },
        _count: { select: { assignments: true } },
      },
    }),
    prisma.roster.findMany({
      distinct: ["month"],
      orderBy: { month: "desc" },
      select: { month: true },
    }),
  ]);

  return ok({
    pods,
    employees,
    brands,
    processes,
    shifts,
    brandProcesses,
    rosterMonths: months.map((m) => m.month),
    issueCatalogue: CODE_CATALOGUE,
    strategies: STRATEGIES,
    coverageLegend: COVERAGE_STATUS_META,
  });
});
