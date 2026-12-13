import { handler, badRequest, ok, query } from "@/server/http";
import { resolveSnapshot } from "@/server/rosterService";
import { analyseBlastRadius } from "@/core/analytics/blastRadius";
import { isValidISODate } from "@/core/calendar";
import type { RouteCtx } from "@/server/crud";

/**
 * "If this person disappears on these days, what breaks?"
 *
 * `?employeeId=...&dates=2026-03-25,2026-03-26`
 */
export const GET = handler(async (req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const params = query(req);
  const employeeId = params.get("employeeId");
  if (!employeeId) throw badRequest("An `employeeId` query parameter is required");

  const { roster, snapshot, ctx: sched } = await resolveSnapshot({ rosterId: id });
  const raw = (params.get("dates") ?? "").split(",").map((d) => d.trim()).filter(Boolean);
  const bad = raw.filter((d) => !isValidISODate(d));
  if (bad.length) throw badRequest(`Not a valid date: ${bad.join(", ")}`);
  const dates = raw.length ? raw : sched.dates;

  const outside = dates.filter((d) => !d.startsWith(roster.month));
  if (outside.length) {
    throw badRequest(
      `${outside.join(", ")} ${outside.length === 1 ? "is" : "are"} outside this roster's month.`,
    );
  }

  const report = analyseBlastRadius(sched, snapshot, employeeId, dates);
  return ok({ rosterId: roster.id, month: roster.month, ...report });
});
