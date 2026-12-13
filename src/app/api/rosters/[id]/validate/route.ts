import { handler, ok } from "@/server/http";
import { revalidate } from "@/server/rosterService";
import type { RouteCtx } from "@/server/crud";

/**
 * Re-validate a stored roster from scratch.
 *
 * Independent of the generator by construction: it reads the saved rows and
 * rebuilds every calendar, availability and eligibility index from the source
 * tables. This is the check publishing is gated on.
 */
export const POST = handler(async (_req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const { result, run, roster } = await revalidate(id, "manual-request");
  return ok({
    rosterId: id,
    rosterStatus: roster.status,
    validationRunId: run.id,
    isValid: result.isValid,
    hardCount: result.hardCount,
    softCount: result.softCount,
    infoCount: result.infoCount,
    summary: result.summary,
    issues: result.issues,
    publishable: result.isValid,
  });
});
