import { handler, ok, parseBody } from "@/server/http";
import { rosterDayEdit } from "@/server/schemas";
import { applyManualEdit } from "@/server/rosterService";
import type { RouteCtx } from "@/server/crud";

/**
 * Edit one cell of the roster grid.
 *
 * The edit is saved and then the whole roster is re-validated, so the response
 * tells the manager exactly what their change broke or fixed - and whether the
 * roster can still be published.
 */
export const PATCH = handler(async (req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const edit = await parseBody(req, rosterDayEdit);
  const result = await applyManualEdit(id, edit);
  return ok({
    rosterId: id,
    day: {
      id: result.day.id,
      employeeId: result.day.employeeId,
      date: result.day.date,
      dayType: result.day.dayType,
      shiftId: result.day.shiftId,
      isManualOverride: result.day.isManualOverride,
    },
    publishable: result.publishable,
    relatedIssues: result.relatedIssues,
    validation: {
      isValid: result.validation.isValid,
      hardCount: result.validation.hardCount,
      softCount: result.validation.softCount,
      summary: result.validation.summary,
    },
  });
});
