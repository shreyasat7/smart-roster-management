import { handler, ok } from "@/server/http";
import { rollback } from "@/server/rosterService";
import type { RouteCtx } from "@/server/crud";

/**
 * Make this version the published one again.
 *
 * Re-validated first: leave, holidays and assignments may have moved on since
 * it was generated, and a version that was valid in October can be invalid
 * today. Rolling back to an invalid roster is refused rather than allowed with
 * a warning.
 */
export const POST = handler(async (_req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const result = await rollback(id);
  return ok({
    rosterId: result.rosterId,
    status: "PUBLISHED",
    archivedRosterIds: result.archived,
    validation: { isValid: result.validation.isValid, summary: result.validation.summary },
  });
});
