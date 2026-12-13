import { handler, badRequest, ok, parseBody } from "@/server/http";
import { compareRequest } from "@/server/schemas";
import { loadEngineConfig, loadSchedulingContext } from "@/server/loadContext";
import { compareStrategies, STRATEGIES, strategyByKey } from "@/core/analytics/compare";

/**
 * Generate the month under several strategies and rank the outcomes.
 *
 * Each candidate goes through the real engine and the real validator, so the
 * comparison is between rosters the manager could actually publish.
 */
export const POST = handler(async (req) => {
  const body = await parseBody(req, compareRequest);
  const config = await loadEngineConfig();
  const ctx = { ...(await loadSchedulingContext(body.month)), config };
  if (ctx.employees.length === 0) {
    throw badRequest("There are no active employees to roster.");
  }

  const chosen = body.strategies?.length
    ? body.strategies.map((key) => {
        const s = strategyByKey(key);
        if (!s) throw badRequest(`Unknown strategy "${key}"`);
        return s;
      })
    : STRATEGIES;

  const report = compareStrategies(ctx, chosen);
  return ok({ available: STRATEGIES, ...report });
});
