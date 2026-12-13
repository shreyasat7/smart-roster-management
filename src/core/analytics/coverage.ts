/**
 * Coverage Intelligence: the per-brand-process, per-day view of whether the
 * client is getting what they are paying for.
 *
 * Statuses are deliberately coarse, because a manager scanning a month-wide
 * grid needs to spot trouble in one pass:
 *
 *   CLOSED      the calendar does not operate - nothing is owed
 *   GAP         fewer people than required          (red)
 *   AT_RISK     exactly met, but only because of a backup, or no slack at all
 *   MET         requirement satisfied with slack
 *   OVER        more people than required (wasted capacity worth reviewing)
 */

import { buildHolidayIndex, isOperatingDay, requiredStaff } from "../operatingCalendar";
import type {
  BrandProcess,
  ISODate,
  RosterSnapshot,
  SchedulingContext,
} from "../types";

export type CoverageStatus = "CLOSED" | "GAP" | "AT_RISK" | "MET" | "OVER";

export interface CoverageCell {
  brandProcessId: string;
  date: ISODate;
  status: CoverageStatus;
  required: number;
  assigned: number;
  employeeIds: string[];
  backfillCount: number;
  /** True when the pool assigned to this process has exactly one person. */
  singleResource: boolean;
}

export interface CoverageRow {
  brandProcessId: string;
  brandId: string;
  processId: string;
  brandName: string;
  processName: string;
  podId: string;
  calendarType: string;
  poolSize: number;
  cells: CoverageCell[];
  operatingDays: number;
  gapDays: number;
  atRiskDays: number;
  coveragePct: number;
}

export interface CoverageMatrix {
  month: string;
  dates: ISODate[];
  rows: CoverageRow[];
  totals: {
    demandCells: number;
    satisfiedCells: number;
    gapCells: number;
    atRiskCells: number;
    coveragePct: number;
    brandProcessesWithGaps: number;
    singleResourceCount: number;
  };
}

export function buildCoverageMatrix(
  ctx: SchedulingContext,
  snapshot: RosterSnapshot,
): CoverageMatrix {
  const holidays = buildHolidayIndex(ctx.publicHolidays);
  const brandById = new Map(ctx.brands.map((b) => [b.id, b]));
  const processById = new Map(ctx.processes.map((p) => [p.id, p]));

  // Who covers what, from the roster itself.
  const cover = new Map<string, { employeeIds: string[]; backfill: number }>();
  for (const day of snapshot.days) {
    if (day.dayType !== "WORK") continue;
    for (const a of day.assignments) {
      const key = `${a.brandProcessId}|${day.date}`;
      const entry = cover.get(key) ?? { employeeIds: [], backfill: 0 };
      entry.employeeIds.push(day.employeeId);
      if (a.isBackfill) entry.backfill++;
      cover.set(key, entry);
    }
  }

  // Standing assignment pool size per brand-process.
  const pool = new Map<string, number>();
  for (const bp of ctx.brandProcesses) pool.set(bp.id, 0);
  for (const a of ctx.assignments) {
    if (pool.has(a.brandProcessId)) pool.set(a.brandProcessId, (pool.get(a.brandProcessId) ?? 0) + 1);
  }

  const rows: CoverageRow[] = [];
  let demandCells = 0;
  let satisfiedCells = 0;
  let gapCells = 0;
  let atRiskCells = 0;

  const sorted = [...ctx.brandProcesses].sort((a, b) => {
    const bn = (brandById.get(a.brandId)?.name ?? "").localeCompare(
      brandById.get(b.brandId)?.name ?? "",
    );
    if (bn !== 0) return bn;
    return (processById.get(a.processId)?.name ?? "").localeCompare(
      processById.get(b.processId)?.name ?? "",
    );
  });

  for (const bp of sorted) {
    const poolSize = pool.get(bp.id) ?? 0;
    const cells: CoverageCell[] = [];
    let operatingDays = 0;
    let gapDays = 0;
    let atRisk = 0;
    let satisfied = 0;

    for (const date of ctx.dates) {
      if (!isOperatingDay(bp, date, holidays)) {
        cells.push({
          brandProcessId: bp.id,
          date,
          status: "CLOSED",
          required: 0,
          assigned: 0,
          employeeIds: [],
          backfillCount: 0,
          singleResource: poolSize === 1,
        });
        continue;
      }

      const required = requiredStaff(bp, date, ctx.coverageOverrides);
      const entry = cover.get(`${bp.id}|${date}`) ?? { employeeIds: [], backfill: 0 };
      const assigned = entry.employeeIds.length;
      operatingDays++;
      demandCells++;

      let status: CoverageStatus;
      if (assigned < required) {
        status = "GAP";
        gapDays++;
        gapCells++;
      } else if (assigned > required) {
        status = "OVER";
        satisfied++;
        satisfiedCells++;
      } else if (entry.backfill > 0) {
        // Met, but only because somebody is covering outside their standing
        // assignment. Being a single-resource process is reported once per row
        // instead - colouring every one of those cells amber made the whole
        // heatmap amber and told the manager nothing actionable.
        status = "AT_RISK";
        atRisk++;
        atRiskCells++;
        satisfied++;
        satisfiedCells++;
      } else {
        status = "MET";
        satisfied++;
        satisfiedCells++;
      }

      cells.push({
        brandProcessId: bp.id,
        date,
        status,
        required,
        assigned,
        employeeIds: [...entry.employeeIds].sort(),
        backfillCount: entry.backfill,
        singleResource: poolSize === 1,
      });
    }

    rows.push({
      brandProcessId: bp.id,
      brandId: bp.brandId,
      processId: bp.processId,
      brandName: brandById.get(bp.brandId)?.name ?? bp.brandId,
      processName: processById.get(bp.processId)?.name ?? bp.processId,
      podId: brandById.get(bp.brandId)?.podId ?? "",
      calendarType: bp.calendarType,
      poolSize,
      cells,
      operatingDays,
      gapDays,
      atRiskDays: atRisk,
      coveragePct: operatingDays ? Math.round((satisfied / operatingDays) * 1000) / 10 : 100,
    });
  }

  return {
    month: ctx.month,
    dates: ctx.dates,
    rows,
    totals: {
      demandCells,
      satisfiedCells,
      gapCells,
      atRiskCells,
      coveragePct: demandCells ? Math.round((satisfiedCells / demandCells) * 1000) / 10 : 100,
      brandProcessesWithGaps: rows.filter((r) => r.gapDays > 0).length,
      singleResourceCount: rows.filter((r) => r.poolSize === 1).length,
    },
  };
}

export const COVERAGE_STATUS_META: Record<
  CoverageStatus,
  { label: string; description: string }
> = {
  CLOSED: { label: "Closed", description: "The brand-process does not operate on this date." },
  GAP: { label: "Gap", description: "Fewer staff than the client requires. Blocks publishing." },
  AT_RISK: {
    label: "Backup cover",
    description:
      "Requirement met, but by someone outside their standing assignment. Worth reviewing.",
  },
  MET: { label: "Covered", description: "Requirement met by the assigned team." },
  OVER: { label: "Over-staffed", description: "More staff than required - capacity worth redeploying." },
};
