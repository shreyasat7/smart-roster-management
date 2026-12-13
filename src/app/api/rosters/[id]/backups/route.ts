import { handler, badRequest, ok, query } from "@/server/http";
import { resolveSnapshot } from "@/server/rosterService";
import { recommendBackups } from "@/core/analytics/backup";
import { isValidISODate } from "@/core/calendar";
import type { RouteCtx } from "@/server/crud";

/**
 * Ranked backup recommendations for one uncovered cell.
 *
 * `?brandProcessId=...&date=2026-03-25&exclude=emp1,emp2`
 */
export const GET = handler(async (req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const params = query(req);
  const brandProcessId = params.get("brandProcessId");
  const date = params.get("date");
  if (!brandProcessId) throw badRequest("A `brandProcessId` query parameter is required");
  if (!date || !isValidISODate(date)) throw badRequest("A valid `date` (YYYY-MM-DD) is required");

  const { roster, snapshot, ctx: sched } = await resolveSnapshot({ rosterId: id });
  if (!date.startsWith(roster.month)) {
    throw badRequest(`${date} is outside this roster's month (${roster.month}).`);
  }
  const exclude = (params.get("exclude") ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  const report = recommendBackups(sched, snapshot, brandProcessId, date, {
    excludeEmployeeIds: exclude,
  });
  return ok({ rosterId: roster.id, ...report });
});
