import { z } from "zod";
import { handler, ok, parseBody } from "@/server/http";
import { regenerate, splitInfeasibilities } from "@/server/rosterService";
import type { RouteCtx } from "@/server/crud";

const body = z.object({ keepManualEdits: z.coerce.boolean().default(true) });

/** Create the next version, by default preserving every manual edit. */
export const POST = handler(async (req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const opts = await parseBody(req, body).catch(() => ({ keepManualEdits: true }));
  const result = await regenerate(id, opts);
  const split = splitInfeasibilities(result.generated.infeasibilities);
  return ok(
    {
      rosterId: result.roster.id,
      version: result.roster.version,
      parentRosterId: id,
      feasible: result.generated.feasible,
      pinnedManualEdits: result.pinnedCount,
      stats: result.generated.stats,
      blockers: split.blockers,
      warnings: split.warnings,
      decisionLog: result.generated.decisionLog,
      validation: {
        isValid: result.validation.isValid,
        hardCount: result.validation.hardCount,
        softCount: result.validation.softCount,
        summary: result.validation.summary,
      },
      publishable: result.validation.isValid,
    },
    201,
  );
});
