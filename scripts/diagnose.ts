/**
 * Developer diagnostic: run the engine + validator against the real seeded
 * database for a month and print a readable report. Not part of the app.
 *   npx tsx scripts/diagnose.ts 2026-03
 */
import { generateRoster } from "../src/core/engine/generate";
import { validateRoster } from "../src/core/validation/validate";
import { buildCoverageMatrix } from "../src/core/analytics/coverage";
import { buildFairnessReport } from "../src/core/analytics/fairness";
import { loadSchedulingContext } from "../src/server/loadContext";
import { prisma } from "../src/server/db";

const month = process.argv[2] ?? "2026-03";

async function main() {
  const ctx = await loadSchedulingContext(month);
  console.log(`Context: ${ctx.employees.length} employees, ${ctx.brandProcesses.length} brand-processes, ${ctx.dates.length} days`);

  const t0 = Date.now();
  const roster = generateRoster(ctx);
  const snap = { month: roster.month, days: roster.days };
  const v = validateRoster(ctx, snap);
  const cov = buildCoverageMatrix(ctx, snap);
  const fair = buildFairnessReport(ctx, snap);

  console.log(`\nGenerated in ${Date.now() - t0}ms. feasible=${roster.feasible}`);
  console.log(`Stats:`, JSON.stringify(roster.stats, null, 0));
  console.log(`\nValidation: valid=${v.isValid} hard=${v.hardCount} soft=${v.softCount} info=${v.infoCount}`);
  console.log(`Coverage: ${cov.totals.coveragePct}% (${cov.totals.satisfiedCells}/${cov.totals.demandCells}), gaps=${cov.totals.gapCells}, atRisk=${cov.totals.atRiskCells}`);
  console.log(`Fairness: workdays ${fair.team.minWorkDays}-${fair.team.maxWorkDays} (mean ${fair.team.meanWorkDays}), gini=${fair.team.giniWorkDays}, pref=${fair.team.preferenceSatisfactionPct}%`);

  console.log(`\n--- Decision log ---`);
  for (const d of roster.decisionLog.filter((x) => !x.employeeId)) console.log(`[${d.step}] ${d.message}`);

  const byCode = new Map<string, number>();
  for (const i of v.issues) byCode.set(i.code, (byCode.get(i.code) ?? 0) + 1);
  console.log(`\n--- Issues by code ---`);
  for (const [k, n] of [...byCode.entries()].sort()) console.log(`${n.toString().padStart(4)}  ${k}`);

  console.log(`\n--- First 12 HARD issues ---`);
  for (const i of v.issues.filter((x) => x.severity === "HARD").slice(0, 12)) {
    console.log(`\n* [${i.code}] ${i.title}`);
    console.log(`  ${i.explanation}`);
  }

  console.log(`\n--- Infeasibilities (${roster.infeasibilities.length}) ---`);
  for (const i of roster.infeasibilities.slice(0, 10)) console.log(`* [${i.code}] ${i.title}`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
