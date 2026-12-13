import { handler, ok } from "@/server/http";
import { resolveSnapshot } from "@/server/rosterService";
import { buildFairnessReport } from "@/core/analytics/fairness";
import type { RouteCtx } from "@/server/crud";

/** Workload, weekend and preference distribution across the team. */
export const GET = handler(async (_req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const { roster, snapshot, ctx: sched } = await resolveSnapshot({ rosterId: id });
  const report = buildFairnessReport(sched, snapshot);
  return ok({ rosterId: roster.id, ...report });
});
