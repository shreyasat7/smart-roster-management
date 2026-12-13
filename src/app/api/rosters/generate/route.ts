import { handler, ok, parseBody } from "@/server/http";
import { generateRequest } from "@/server/schemas";
import { generateAndStore, splitInfeasibilities } from "@/server/rosterService";

/**
 * Generate a draft roster for a month.
 *
 * Always returns the engine's verdict AND an independent validation of what
 * was stored, so the caller never has to take the generator's word for it.
 */
export const POST = handler(async (req) => {
  const body = await parseBody(req, generateRequest);
  const { roster, generated, validation } = await generateAndStore(body);
  const split = splitInfeasibilities(generated.infeasibilities);
  return ok(
    {
      rosterId: roster.id,
      month: roster.month,
      name: roster.name,
      version: roster.version,
      status: roster.status,
      feasible: generated.feasible,
      stats: generated.stats,
      blockers: split.blockers,
      warnings: split.warnings,
      decisionLog: generated.decisionLog,
      validation: {
        isValid: validation.isValid,
        hardCount: validation.hardCount,
        softCount: validation.softCount,
        infoCount: validation.infoCount,
        summary: validation.summary,
      },
      publishable: validation.isValid && generated.feasible,
    },
    201,
  );
});
