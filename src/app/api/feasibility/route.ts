import { handler, monthParam, ok } from "@/server/http";
import { loadEngineConfig, loadSchedulingContext } from "@/server/loadContext";
import { feasibilityFor } from "@/core/engine/feasibility";
import { splitInfeasibilities } from "@/server/rosterService";

/**
 * Pre-flight check for a month: can it be staffed at all, before any roster is
 * generated? Useful straight after approving a block of leave.
 */
export const GET = handler(async (req) => {
  const month = monthParam(req)!;
  const config = await loadEngineConfig();
  const ctx = { ...(await loadSchedulingContext(month)), config };
  const report = feasibilityFor(ctx);
  const split = splitInfeasibilities(report.infeasibilities);
  return ok({
    month,
    employeeCount: ctx.employees.length,
    brandProcessCount: ctx.brandProcesses.length,
    feasible: report.feasible,
    blockers: split.blockers,
    warnings: split.warnings,
    impossibleCells: report.impossibleCells,
    weeklyOffTensions: report.weeklyOffTensions,
  });
});
