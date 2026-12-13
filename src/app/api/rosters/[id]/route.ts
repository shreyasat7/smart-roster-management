import { prisma } from "@/server/db";
import { handler, notFound, ok } from "@/server/http";
import { writeAudit } from "@/server/audit";
import { splitInfeasibilities } from "@/server/rosterService";
import type { RouteCtx } from "@/server/crud";

/** Full roster: every employee-day, its assignments, and the latest validation. */
export const GET = handler(async (_req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const roster = await prisma.roster.findUnique({
    where: { id },
    include: {
      days: {
        orderBy: [{ date: "asc" }, { employeeId: "asc" }],
        include: {
          assignments: {
            include: {
              brandProcess: {
                include: {
                  brand: { select: { id: true, code: true, name: true, tier: true, podId: true } },
                  process: { select: { id: true, code: true, name: true } },
                },
              },
            },
          },
          employee: {
            select: { id: true, name: true, empCode: true, podId: true, role: true },
          },
          shift: { select: { id: true, code: true, name: true } },
        },
      },
      validationRuns: { orderBy: { createdAt: "desc" }, take: 1 },
      parent: { select: { id: true, version: true } },
      revisions: { select: { id: true, version: true, status: true }, orderBy: { version: "asc" } },
    },
  });
  if (!roster) throw notFound("Roster");

  const run = roster.validationRuns[0];
  const issues = run
    ? await prisma.validationIssue.findMany({
        where: { validationRunId: run.id },
        orderBy: [{ severity: "asc" }, { code: "asc" }, { date: "asc" }],
      })
    : [];

  return ok({
    id: roster.id,
    month: roster.month,
    name: roster.name,
    status: roster.status,
    version: roster.version,
    parent: roster.parent,
    revisions: roster.revisions,
    feasible: roster.feasible,
    stats: JSON.parse(roster.statsJson || "{}"),
    decisionLog: JSON.parse(roster.decisionLogJson || "[]"),
    blockers: splitInfeasibilities(roster.infeasibilityJson).blockers,
    warnings: splitInfeasibilities(roster.infeasibilityJson).warnings,
    config: JSON.parse(roster.configJson || "{}"),
    createdBy: roster.createdBy,
    createdAt: roster.createdAt,
    publishedAt: roster.publishedAt,
    publishedBy: roster.publishedBy,
    notes: roster.notes,
    days: roster.days,
    validation: run
      ? {
          id: run.id,
          isValid: run.isValid,
          hardCount: run.hardCount,
          softCount: run.softCount,
          infoCount: run.infoCount,
          summary: JSON.parse(run.summaryJson || "{}"),
          createdAt: run.createdAt,
          issues: issues.map((i) => ({ ...i, context: JSON.parse(i.contextJson || "{}") })),
        }
      : null,
  });
});

/** Delete a draft. Published versions stay on record and must be archived instead. */
export const DELETE = handler(async (_req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const roster = await prisma.roster.findUnique({ where: { id } });
  if (!roster) throw notFound("Roster");
  if (roster.status === "PUBLISHED") {
    const { conflict } = await import("@/server/http");
    throw conflict(
      "A published roster cannot be deleted - people are working to it. Publish another " +
        "version instead, which archives this one.",
    );
  }
  await prisma.roster.delete({ where: { id } });
  await writeAudit({
    action: "DELETE",
    entityType: "roster",
    entityId: id,
    summary: `Deleted ${roster.status.toLowerCase()} roster ${roster.name} (v${roster.version})`,
    before: { month: roster.month, version: roster.version, status: roster.status },
  });
  return ok({ id, deleted: true });
});
