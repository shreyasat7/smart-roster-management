import { prisma } from "@/server/db";
import { handler, ok, query } from "@/server/http";

/** Saved what-if scenarios, newest first. */
export const GET = handler(async (req) => {
  const where: Record<string, unknown> = {};
  const baseRosterId = query(req).get("baseRosterId");
  if (baseRosterId) where.baseRosterId = baseRosterId;

  const items = await prisma.scenario.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { baseRoster: { select: { id: true, month: true, name: true, version: true } } },
  });
  return ok({
    items: items.map((s) => ({
      id: s.id,
      name: s.name,
      baseRoster: s.baseRoster,
      changes: JSON.parse(s.changesJson || "[]"),
      result: JSON.parse(s.resultJson || "{}"),
      applied: s.applied,
      createdBy: s.createdBy,
      createdAt: s.createdAt,
    })),
    total: items.length,
  });
});
