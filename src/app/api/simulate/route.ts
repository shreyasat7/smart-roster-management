import { prisma } from "@/server/db";
import { handler, ok, parseBody } from "@/server/http";
import { simulateRequest } from "@/server/schemas";
import { resolveSnapshot } from "@/server/rosterService";
import { simulate } from "@/core/scenario/simulate";
import { writeAudit } from "@/server/audit";
import type { ScenarioChange } from "@/core/scenario/simulate";

/**
 * The what-if simulator.
 *
 * Runs the production engine on a cloned context, so the preview is exactly
 * what committing the change would produce - not an estimate. Nothing is
 * written to the live tables; `save: true` only records the scenario and its
 * result for later reference.
 */
export const POST = handler(async (req) => {
  const body = await parseBody(req, simulateRequest);
  const { roster, snapshot, ctx } = await resolveSnapshot({
    rosterId: body.baseRosterId,
    month: body.month,
  });

  const result = simulate(ctx, snapshot, body.changes as ScenarioChange[]);

  let scenarioId: string | null = null;
  if (body.save) {
    const saved = await prisma.scenario.create({
      data: {
        name: body.name?.trim() || `Scenario on ${roster.month}`,
        baseRosterId: roster.id,
        changesJson: JSON.stringify(body.changes),
        // The full scenario roster is large and reproducible; store the verdict.
        resultJson: JSON.stringify({
          verdict: result.diff.verdict,
          headline: result.diff.headline,
          diff: result.diff,
        }),
        createdBy: process.env.OPS_ACTOR_NAME ?? "ops.manager",
      },
    });
    scenarioId = saved.id;
    await writeAudit({
      action: "SIMULATE",
      entityType: "scenario",
      entityId: saved.id,
      summary: `Saved scenario "${saved.name}": ${result.diff.verdict} - ${result.diff.headline}`,
      after: { changes: body.changes, verdict: result.diff.verdict },
    });
  }

  return ok({
    scenarioId,
    baseRosterId: roster.id,
    month: roster.month,
    changes: result.changes,
    headline: result.diff.headline,
    verdict: result.diff.verdict,
    diff: result.diff,
    base: {
      isValid: result.baseValidation.isValid,
      hardCount: result.baseValidation.hardCount,
      softCount: result.baseValidation.softCount,
      summary: result.baseValidation.summary,
    },
    scenario: {
      feasible: result.scenarioRoster.feasible,
      isValid: result.scenarioValidation.isValid,
      hardCount: result.scenarioValidation.hardCount,
      softCount: result.scenarioValidation.softCount,
      summary: result.scenarioValidation.summary,
      infeasibilities: result.scenarioRoster.infeasibilities,
      stats: result.scenarioRoster.stats,
      issues: result.scenarioValidation.issues.filter((i) => i.severity === "HARD").slice(0, 50),
    },
  });
});
