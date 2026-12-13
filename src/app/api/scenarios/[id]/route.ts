import { prisma } from "@/server/db";
import { handler, notFound, ok } from "@/server/http";
import { writeAudit } from "@/server/audit";
import type { RouteCtx } from "@/server/crud";

export const GET = handler(async (_req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const s = await prisma.scenario.findUnique({
    where: { id },
    include: { baseRoster: { select: { id: true, month: true, name: true, version: true } } },
  });
  if (!s) throw notFound("Scenario");
  return ok({
    ...s,
    changes: JSON.parse(s.changesJson || "[]"),
    result: JSON.parse(s.resultJson || "{}"),
  });
});

export const DELETE = handler(async (_req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const s = await prisma.scenario.findUnique({ where: { id } });
  if (!s) throw notFound("Scenario");
  await prisma.scenario.delete({ where: { id } });
  await writeAudit({
    action: "DELETE",
    entityType: "scenario",
    entityId: id,
    summary: `Deleted scenario "${s.name}"`,
  });
  return ok({ id, deleted: true });
});
