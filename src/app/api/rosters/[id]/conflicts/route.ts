import { prisma } from "@/server/db";
import { handler, notFound, ok, query } from "@/server/http";
import { CODE_CATALOGUE } from "@/core/validation/codes";
import { revalidate, splitInfeasibilities } from "@/server/rosterService";
import type { RouteCtx } from "@/server/crud";

/**
 * The Conflict Centre feed.
 *
 * Reads the stored validation run by default so the page loads fast; pass
 * `?fresh=true` to re-run the validator first, which is what the manager wants
 * after changing leave or assignments.
 */
export const GET = handler(async (req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const params = query(req);

  if (params.get("fresh") === "true") await revalidate(id, "conflict-centre");

  const roster = await prisma.roster.findUnique({
    where: { id },
    include: { validationRuns: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!roster) throw notFound("Roster");
  const run = roster.validationRuns[0];
  if (!run) {
    return ok({
      rosterId: id,
      month: roster.month,
      catalogue: CODE_CATALOGUE,
      validationRun: null,
      issues: [],
      total: 0,
      message: "This roster has not been validated yet.",
    });
  }

  const where: Record<string, unknown> = { validationRunId: run.id };
  const severity = params.get("severity");
  if (severity && severity !== "all") where.severity = severity;
  const code = params.get("code");
  if (code && code !== "all") where.code = code;
  const employeeId = params.get("employeeId");
  if (employeeId) where.employeeId = employeeId;
  const brandProcessId = params.get("brandProcessId");
  if (brandProcessId) where.brandProcessId = brandProcessId;
  const date = params.get("date");
  if (date) where.date = date;

  const issues = await prisma.validationIssue.findMany({
    where,
    orderBy: [{ severity: "asc" }, { code: "asc" }, { date: "asc" }],
    include: {
      employee: { select: { id: true, name: true, empCode: true, podId: true } },
      brandProcess: {
        include: {
          brand: { select: { id: true, code: true, name: true, tier: true } },
          process: { select: { id: true, code: true, name: true } },
        },
      },
    },
  });

  return ok({
    rosterId: id,
    month: roster.month,
    rosterStatus: roster.status,
    feasible: roster.feasible,
    blockers: splitInfeasibilities(roster.infeasibilityJson).blockers,
    warnings: splitInfeasibilities(roster.infeasibilityJson).warnings,
    catalogue: CODE_CATALOGUE,
    validationRun: {
      id: run.id,
      isValid: run.isValid,
      hardCount: run.hardCount,
      softCount: run.softCount,
      infoCount: run.infoCount,
      summary: JSON.parse(run.summaryJson || "{}"),
      triggeredBy: run.triggeredBy,
      createdAt: run.createdAt,
    },
    issues: issues.map((i) => ({ ...i, context: JSON.parse(i.contextJson || "{}") })),
    total: issues.length,
  });
});
