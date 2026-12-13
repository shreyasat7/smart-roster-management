import { prisma } from "@/server/db";
import { handler, ok, query } from "@/server/http";
import { splitInfeasibilities } from "@/server/rosterService";

/** Every roster version, newest month first, with its latest validation verdict. */
export const GET = handler(async (req) => {
  const params = query(req);
  const where: Record<string, unknown> = {};
  const month = params.get("month");
  if (month) where.month = month;
  const status = params.get("status");
  if (status && status !== "all") where.status = status;

  const rosters = await prisma.roster.findMany({
    where,
    orderBy: [{ month: "desc" }, { version: "desc" }],
    include: {
      validationRuns: { orderBy: { createdAt: "desc" }, take: 1 },
      _count: { select: { days: true, revisions: true } },
    },
  });

  return ok({
    items: rosters.map((r) => ({
      id: r.id,
      month: r.month,
      name: r.name,
      status: r.status,
      version: r.version,
      parentRosterId: r.parentRosterId,
      feasible: r.feasible,
      stats: JSON.parse(r.statsJson || "{}"),
      blockerCount: splitInfeasibilities(r.infeasibilityJson).blockers.length,
      warningCount: splitInfeasibilities(r.infeasibilityJson).warnings.length,
      createdBy: r.createdBy,
      createdAt: r.createdAt,
      publishedAt: r.publishedAt,
      publishedBy: r.publishedBy,
      notes: r.notes,
      dayCount: r._count.days,
      revisionCount: r._count.revisions,
      latestValidation: r.validationRuns[0]
        ? {
            id: r.validationRuns[0].id,
            isValid: r.validationRuns[0].isValid,
            hardCount: r.validationRuns[0].hardCount,
            softCount: r.validationRuns[0].softCount,
            infoCount: r.validationRuns[0].infoCount,
            summary: JSON.parse(r.validationRuns[0].summaryJson || "{}"),
            createdAt: r.validationRuns[0].createdAt,
          }
        : null,
    })),
    total: rosters.length,
  });
});
