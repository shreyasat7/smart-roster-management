import { prisma } from "@/server/db";
import { handler, ok, query } from "@/server/http";

/** The change history. Newest first, filterable by entity. */
export const GET = handler(async (req) => {
  const params = query(req);
  const where: Record<string, unknown> = {};
  const entityType = params.get("entityType");
  if (entityType && entityType !== "all") where.entityType = entityType;
  const entityId = params.get("entityId");
  if (entityId) where.entityId = entityId;
  const action = params.get("action");
  if (action && action !== "all") where.action = action;

  const take = Math.min(Number(params.get("limit") ?? 100) || 100, 500);
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take }),
    prisma.auditLog.count({ where }),
  ]);

  return ok({
    items: items.map((a) => ({
      ...a,
      before: a.beforeJson ? JSON.parse(a.beforeJson) : null,
      after: a.afterJson ? JSON.parse(a.afterJson) : null,
    })),
    total,
    returned: items.length,
  });
});
