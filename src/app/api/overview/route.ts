import { prisma } from "@/server/db";
import { handler, monthParam, ok } from "@/server/http";
import { currentRosterId, resolveSnapshot, splitInfeasibilities } from "@/server/rosterService";
import { buildCoverageMatrix } from "@/core/analytics/coverage";
import { buildFairnessReport } from "@/core/analytics/fairness";
import { monthLabel } from "@/core/calendar";

/**
 * The dashboard. One request, because the landing page should not stutter in
 * while six endpoints answer.
 *
 * Deliberately honest when there is no roster yet: it returns the shape of the
 * organisation and says the month is unrostered, rather than inventing zeros
 * that look like a failure.
 */
export const GET = handler(async (req) => {
  const month = monthParam(req)!;

  const [
    employeeCount, activeEmployees, podCount, brandCount, processCount,
    brandProcessCount, assignmentCount, pendingLeaves, approvedLeavesThisMonth,
    holidays, availableCompOffs, recentAudit,
  ] = await Promise.all([
    prisma.employee.count(),
    prisma.employee.count({ where: { status: "ACTIVE" } }),
    prisma.pod.count(),
    prisma.brand.count({ where: { status: "ACTIVE" } }),
    prisma.process.count(),
    prisma.brandProcess.count({ where: { active: true } }),
    prisma.assignment.count(),
    prisma.leaveRequest.count({ where: { status: "PENDING" } }),
    prisma.leaveRequest.count({
      where: {
        status: "APPROVED",
        AND: [{ startDate: { lte: `${month}-31` } }, { endDate: { gte: `${month}-01` } }],
      },
    }),
    prisma.publicHoliday.findMany({ where: { date: { startsWith: month } }, orderBy: { date: "asc" } }),
    prisma.compOff.count({ where: { status: "AVAILABLE" } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);

  // How many brand processes depend on exactly one person? This is the number
  // the business actually cares about, and it is a property of the
  // assignments, not of any roster.
  const perBrandProcess = await prisma.brandProcess.findMany({
    where: { active: true },
    select: {
      id: true,
      brand: { select: { id: true, code: true, name: true, tier: true } },
      process: { select: { code: true, name: true } },
      _count: { select: { assignments: true } },
    },
  });
  const singleResource = perBrandProcess.filter((bp) => bp._count.assignments === 1);
  const unowned = perBrandProcess.filter((bp) => bp._count.assignments === 0);

  const rosterId = await currentRosterId(month);
  let roster: Record<string, unknown> | null = null;

  if (rosterId) {
    const { roster: row, snapshot, ctx } = await resolveSnapshot({ rosterId });
    const coverage = buildCoverageMatrix(ctx, snapshot);
    const fairness = buildFairnessReport(ctx, snapshot);
    const latestRun = await prisma.validationRun.findFirst({
      where: { rosterId },
      orderBy: { createdAt: "desc" },
    });
    const versions = await prisma.roster.count({ where: { month } });

    roster = {
      id: row.id,
      name: row.name,
      status: row.status,
      version: row.version,
      versions,
      feasible: row.feasible,
      publishedAt: row.publishedAt,
      stats: JSON.parse(row.statsJson || "{}"),
      blockerCount: splitInfeasibilities(row.infeasibilityJson).blockers.length,
      warningCount: splitInfeasibilities(row.infeasibilityJson).warnings.length,
      coverage: coverage.totals,
      validation: latestRun
        ? {
            isValid: latestRun.isValid,
            hardCount: latestRun.hardCount,
            softCount: latestRun.softCount,
            infoCount: latestRun.infoCount,
            createdAt: latestRun.createdAt,
          }
        : null,
      fairness: {
        meanWorkDays: fairness.team.meanWorkDays,
        minWorkDays: fairness.team.minWorkDays,
        maxWorkDays: fairness.team.maxWorkDays,
        giniWorkDays: fairness.team.giniWorkDays,
        preferenceSatisfactionPct: fairness.team.preferenceSatisfactionPct,
        employeesOverConsecutiveLimit: fairness.team.employeesOverConsecutiveLimit,
        employeesBelowOffQuota: fairness.team.employeesBelowOffQuota,
      },
      publishable: latestRun?.isValid === true && row.status !== "PUBLISHED",
    };
  }

  return ok({
    month,
    monthLabel: monthLabel(month),
    organisation: {
      employeeCount,
      activeEmployees,
      podCount,
      brandCount,
      processCount,
      brandProcessCount,
      assignmentCount,
      singleResourceCount: singleResource.length,
      singleResourcePct:
        perBrandProcess.length === 0
          ? 0
          : Math.round((singleResource.length / perBrandProcess.length) * 1000) / 10,
      unownedCount: unowned.length,
      unowned: unowned.map((bp) => ({
        brandProcessId: bp.id,
        label: `${bp.brand.name} / ${bp.process.name}`,
        tier: bp.brand.tier,
      })),
      singlePointsOfFailure: singleResource
        .filter((bp) => bp.brand.tier === "ENTERPRISE")
        .map((bp) => ({
          brandProcessId: bp.id,
          label: `${bp.brand.name} / ${bp.process.name}`,
          tier: bp.brand.tier,
        })),
    },
    people: { pendingLeaves, approvedLeavesThisMonth, availableCompOffs },
    holidays,
    roster,
    rostered: roster != null,
    recentActivity: recentAudit.map((a) => ({
      id: a.id,
      actor: a.actor,
      action: a.action,
      entityType: a.entityType,
      summary: a.summary,
      createdAt: a.createdAt,
    })),
  });
});
