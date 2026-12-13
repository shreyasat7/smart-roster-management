import { handler, ok, parseBody } from "@/server/http";
import { publishRequest } from "@/server/schemas";
import { publish } from "@/server/rosterService";
import type { RouteCtx } from "@/server/crud";

/**
 * Publish a roster. Refused with a 409 and the blocking issues if a fresh
 * independent validation finds any hard violation.
 */
export const POST = handler(async (req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, publishRequest).catch(() => ({ notes: null }));
  const result = await publish(id, body.notes ?? null);
  return ok({
    rosterId: result.rosterId,
    status: "PUBLISHED",
    archivedRosterIds: result.archived,
    validation: {
      isValid: result.validation.isValid,
      hardCount: result.validation.hardCount,
      softCount: result.validation.softCount,
      summary: result.validation.summary,
    },
  });
});
