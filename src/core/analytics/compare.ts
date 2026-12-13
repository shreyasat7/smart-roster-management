/**
 * Alternative Roster Comparison.
 *
 * Generates the same month under several named strategies and scores each on
 * the four axes a manager trades off in practice: client coverage, fairness,
 * preference satisfaction and resilience. Because the engine is deterministic,
 * each strategy is reproducible - the differences come from the configuration,
 * not from chance.
 */

import { generateRoster } from "../engine/generate";
import { validateRoster } from "../validation/validate";
import { buildCoverageMatrix } from "./coverage";
import { buildFairnessReport } from "./fairness";
import type { EngineConfig, GeneratedRoster, SchedulingContext } from "../types";

export interface StrategyDefinition {
  key: string;
  name: string;
  description: string;
  configPatch: Partial<EngineConfig>;
}

export const STRATEGIES: StrategyDefinition[] = [
  {
    key: "balanced",
    name: "Balanced (default)",
    description:
      "Weighs fairness, preferences, run length and weekend spread roughly evenly. The everyday choice.",
    configPatch: {},
  },
  {
    key: "coverage-first",
    name: "Coverage first",
    description:
      "Allows trained backups freely and relaxes weekly-off enforcement to a reported violation, maximising client cover.",
    configPatch: { allowSkillPoolBackfill: true, enforceWeeklyOffQuota: false },
  },
  {
    key: "people-first",
    name: "People first",
    description:
      "Protects employee preferences and limits long runs, accepting more at-risk coverage cells.",
    configPatch: { weightPreference: 45, weightConsecutive: 35, weightFairness: 15, weightWeekend: 5 },
  },
  {
    key: "no-backfill",
    name: "Strict staffing model",
    description:
      "Forbids cover outside standing assignments. Shows the true cost of the current staffing plan.",
    configPatch: { allowSkillPoolBackfill: false },
  },
];

export interface StrategyOutcome {
  key: string;
  name: string;
  description: string;
  feasible: boolean;
  coveragePct: number;
  gapCells: number;
  atRiskCells: number;
  hardViolations: number;
  softViolations: number;
  softScore: number;
  fairnessSpread: number;
  giniWorkDays: number;
  preferenceSatisfactionPct: number;
  backfillAssignments: number;
  offDaysMoved: number;
  employeesOverRunLimit: number;
  /** Weighted 0-100 overall, for the default ranking. */
  /** Composite publish-quality score, or null when the roster cannot be published. */
  overall: number | null;
  /** 1 is the recommended strategy. Assigned after ranking. */
  rank?: number;
  roster: GeneratedRoster;
}

export interface ComparisonReport {
  month: string;
  outcomes: StrategyOutcome[];
  recommendedKey: string;
  rationale: string;
}

export function compareStrategies(
  ctx: SchedulingContext,
  strategies: StrategyDefinition[] = STRATEGIES,
): ComparisonReport {
  const outcomes: StrategyOutcome[] = [];

  for (const s of strategies) {
    const variantCtx: SchedulingContext = {
      ...ctx,
      config: { ...ctx.config, ...s.configPatch },
    };
    const roster = generateRoster(variantCtx);
    const snapshot = { month: roster.month, days: roster.days };
    const validation = validateRoster(variantCtx, snapshot);
    const coverage = buildCoverageMatrix(variantCtx, snapshot);
    const fairness = buildFairnessReport(variantCtx, snapshot);

    /*
     * A composite "how good is this to publish" score, but only for rosters
     * that CAN be published. Scoring an infeasible roster invites a false
     * comparison: a strategy that refuses to stretch anybody scores well on
     * every people metric precisely because it leaves clients uncovered, and
     * it showed up as the best number in the table while being the one option
     * the manager must not choose. Unpublishable strategies get `null` and the
     * UI says why instead.
     */
    const feasible = roster.feasible && validation.isValid;
    const overall = feasible
      ? Math.round(
          (coverage.totals.coveragePct * 0.45 +
            roster.stats.softScore * 0.25 +
            fairness.team.preferenceSatisfactionPct * 0.15 +
            Math.max(0, 100 - coverage.totals.atRiskCells) * 0.15) *
            10,
        ) / 10
      : null;

    outcomes.push({
      key: s.key,
      name: s.name,
      description: s.description,
      feasible,
      coveragePct: coverage.totals.coveragePct,
      gapCells: coverage.totals.gapCells,
      atRiskCells: coverage.totals.atRiskCells,
      hardViolations: validation.hardCount,
      softViolations: validation.softCount,
      softScore: roster.stats.softScore,
      fairnessSpread: fairness.team.spreadWorkDays,
      giniWorkDays: fairness.team.giniWorkDays,
      preferenceSatisfactionPct: fairness.team.preferenceSatisfactionPct,
      backfillAssignments: roster.stats.backfillAssignments,
      offDaysMoved: roster.stats.offDaysMoved,
      employeesOverRunLimit: fairness.team.employeesOverConsecutiveLimit,
      overall,
      roster,
    });
  }

  // A roster with hard violations is never recommended, however well it scores.
  const ranked = [...outcomes].sort(
    (a, b) =>
      Number(b.feasible) - Number(a.feasible) ||
      a.gapCells - b.gapCells ||
      (b.overall ?? -1) - (a.overall ?? -1) ||
      a.key.localeCompare(b.key),
  );
  ranked.forEach((o, i) => {
    o.rank = i + 1;
  });
  const best = ranked[0];

  const rationale = best
    ? best.gapCells === 0
      ? `"${best.name}" is recommended: it closes every coverage cell ` +
        `(${best.coveragePct}% coverage) with ${best.softViolations} soft violation(s) and a ` +
        `fairness spread of ${best.fairnessSpread} day(s).`
      : `No strategy closes every gap. "${best.name}" comes closest with ${best.gapCells} ` +
        `remaining gap cell(s). The underlying staffing model needs a change, not a scheduling tweak.`
    : "No strategies were evaluated.";

  return {
    month: ctx.month,
    outcomes,
    recommendedKey: best?.key ?? "balanced",
    rationale,
  };
}

/** The strategy keys the API accepts. Kept in step with `STRATEGIES` by the test suite. */
export type StrategyKey = "balanced" | "coverage-first" | "people-first" | "no-backfill";

export function strategyByKey(key: string): StrategyDefinition | undefined {
  return STRATEGIES.find((s) => s.key === key);
}
