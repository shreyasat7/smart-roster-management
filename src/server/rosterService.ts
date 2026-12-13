import { prisma } from "./db";
import { badRequest, conflict, notFound } from "./http";
import { writeAudit } from "./audit";
import { loadEngineConfig, loadRosterSnapshot, loadSchedulingContext } from "./loadContext";
import { generateRoster } from "@/core/engine/generate";
import { validateRoster } from "@/core/validation/validate";
import { strategyByKey, type StrategyKey } from "@/core/analytics/compare";
import { monthLabel } from "@/core/calendar";
import type {
  DayType,
  EngineConfig,
  RosterDayPlan,
  RosterSnapshot,
  SchedulingContext,
  ValidationResult,
} from "@/core/types";

/**
 * Everything that turns a scheduling decision into a stored, publishable
 * document.
 *
 * The rule this file exists to enforce: a roster is only ever published after
 * an independent validation run over the STORED rows has passed. The generator
 * reporting `feasible: true` is not accepted as evidence - the validator
 * rebuilds its own view of the world from the database and has to agree. If
 * the two ever disagree, publishing is refused and the manager is shown why.
 */

export const ROSTER_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type RosterStatus = (typeof ROSTER_STATUSES)[number];

async function contextFor(month: string, overrides?: Partial<EngineConfig>) {
  const base = await loadEngineConfig();
  const ctx = await loadSchedulingContext(month);
  return { ...ctx, config: { ...base, ...overrides } } satisfies SchedulingContext;
}

/** Persist a generated plan as a new roster row plus its day/assignment rows. */
async function persistRoster(args: {
  month: string;
  name: string;
  version: number;
  parentRosterId?: string | null;
  notes?: string | null;
  generated: ReturnType<typeof generateRoster>;
}) {
  const { generated } = args;
  const roster = await prisma.roster.create({
    data: {
      month: args.month,
      name: args.name,
      status: "DRAFT",
      version: args.version,
      parentRosterId: args.parentRosterId ?? null,
      feasible: generated.feasible,
      statsJson: JSON.stringify(generated.stats),
      decisionLogJson: JSON.stringify(generated.decisionLog),
      infeasibilityJson: JSON.stringify(generated.infeasibilities),
      configJson: JSON.stringify(generated.config),
      createdBy: process.env.OPS_ACTOR_NAME ?? "ops.manager",
      notes: args.notes ?? null,
    },
  });

  // One row per employee-day, with its brand-process assignments hanging off
  // it. Written in chunks because a month for 39 people is ~1,200 day rows and
  // SQLite has a bind-parameter ceiling.
  for (const chunk of chunked(generated.days, 200)) {
    await prisma.$transaction(
      chunk.map((day) =>
        prisma.rosterDay.create({
          data: {
            rosterId: roster.id,
            employeeId: day.employeeId,
            date: day.date,
            dayType: day.dayType,
            shiftId: day.shiftId,
            isManualOverride: day.isManualOverride,
            note: day.note ?? null,
            assignments: {
              create: day.assignments.map((a) => ({
                brandProcessId: a.brandProcessId,
                isBackfill: a.isBackfill,
                isManualOverride: a.isManualOverride ?? false,
              })),
            },
          },
        }),
      ),
    );
  }
  return roster;
}

/** Store a validation result and its issues against a roster. */
export async function saveValidation(
  rosterId: string,
  result: ValidationResult,
  triggeredBy: string,
) {
  const run = await prisma.validationRun.create({
    data: {
      rosterId,
      isValid: result.isValid,
      hardCount: result.hardCount,
      softCount: result.softCount,
      infoCount: result.infoCount,
      summaryJson: JSON.stringify(result.summary),
      triggeredBy,
    },
  });
  for (const chunk of chunked(result.issues, 300)) {
    await prisma.validationIssue.createMany({
      data: chunk.map((issue) => ({
        validationRunId: run.id,
        severity: issue.severity,
        code: issue.code,
        title: issue.title,
        explanation: issue.explanation,
        recommendation: issue.recommendation ?? null,
        date: issue.date ?? null,
        employeeId: issue.employeeId ?? null,
        brandProcessId: issue.brandProcessId ?? null,
        contextJson: JSON.stringify(issue.context ?? {}),
      })),
    });
  }
  return run;
}

/**
 * Re-read the stored roster and validate it from scratch.
 *
 * This is the independence guarantee: it does not look at the generator's
 * output or its claimed verdict. It loads the rows that are actually in the
 * database and re-derives every calendar, availability and eligibility index
 * from the source tables.
 */
export async function revalidate(rosterId: string, triggeredBy = "system") {
  const roster = await prisma.roster.findUnique({ where: { id: rosterId } });
  if (!roster) throw notFound("Roster");
  const snapshot = await loadRosterSnapshot(rosterId);
  if (!snapshot) throw notFound("Roster");
  const ctx = await contextFor(roster.month, JSON.parse(roster.configJson || "{}"));
  const result = validateRoster(ctx, snapshot);
  const run = await saveValidation(rosterId, result, triggeredBy);
  return { roster, result, run, snapshot, ctx };
}

export interface GenerateArgs {
  month: string;
  name?: string;
  strategy?: StrategyKey;
  notes?: string | null;
}

/** Generate a fresh draft for a month, validate it, and store both. */
export async function generateAndStore(args: GenerateArgs) {
  const strategy = args.strategy ? strategyByKey(args.strategy) : undefined;
  if (args.strategy && !strategy) throw badRequest(`Unknown strategy "${args.strategy}"`);
  const overrides = strategy?.configPatch;
  const ctx = await contextFor(args.month, overrides);
  if (ctx.employees.length === 0) {
    throw badRequest(
      "There are no active employees to roster. Add employees, or seed the sample data first.",
    );
  }

  const generated = generateRoster(ctx);
  const existing = await prisma.roster.count({ where: { month: args.month } });
  const roster = await persistRoster({
    month: args.month,
    name: args.name?.trim() || `${monthLabel(args.month)} roster`,
    version: existing + 1,
    notes: args.notes,
    generated,
  });

  const { result, run } = await revalidate(roster.id, "generation");
  await writeAudit({
    action: "GENERATE",
    entityType: "roster",
    entityId: roster.id,
    summary:
      `Generated ${roster.name} (v${roster.version}) - ` +
      `${generated.feasible ? "feasible" : "INFEASIBLE"}, ` +
      `${result.hardCount} hard and ${result.softCount} soft findings`,
    after: { month: args.month, strategy: args.strategy ?? "balanced", stats: generated.stats },
  });

  return { roster, generated, validation: result, validationRunId: run.id };
}

/**
 * Publish a roster.
 *
 * Refuses unless a validation run performed right now, against the stored
 * rows, reports zero hard violations. The generator's own verdict is reported
 * alongside but is never the deciding vote.
 */
export async function publish(rosterId: string, notes?: string | null) {
  const { roster, result } = await revalidate(rosterId, "publish-check");

  if (roster.status === "PUBLISHED") {
    throw conflict("This roster is already published.");
  }
  if (roster.status === "ARCHIVED") {
    throw conflict(
      "This version has been archived. Roll it back to make it current, or generate a new one.",
    );
  }
  if (!result.isValid) {
    throw conflict(
      `Publishing is blocked: an independent validation of the saved roster found ` +
        `${result.hardCount} hard constraint violation(s). Resolve them in the ` +
        `Conflict Centre, or regenerate, then publish.`,
      {
        hardCount: result.hardCount,
        blockingIssues: result.issues
          .filter((i) => i.severity === "HARD")
          .slice(0, 20)
          .map((i) => ({
            code: i.code,
            title: i.title,
            explanation: i.explanation,
            recommendation: i.recommendation,
            date: i.date,
          })),
      },
    );
  }

  // Only one published roster per month. The previous one is archived rather
  // than deleted so the change history and rollback stay available.
  const superseded = await prisma.roster.findMany({
    where: { month: roster.month, status: "PUBLISHED", id: { not: rosterId } },
  });
  await prisma.$transaction([
    ...superseded.map((r) =>
      prisma.roster.update({ where: { id: r.id }, data: { status: "ARCHIVED" } }),
    ),
    prisma.roster.update({
      where: { id: rosterId },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
        publishedBy: process.env.OPS_ACTOR_NAME ?? "ops.manager",
        notes: notes ?? roster.notes,
      },
    }),
  ]);

  await writeAudit({
    action: "PUBLISH",
    entityType: "roster",
    entityId: rosterId,
    summary:
      `Published ${roster.name} (v${roster.version}) after independent validation ` +
      `(${result.softCount} soft findings accepted)` +
      (superseded.length ? `, archiving v${superseded.map((r) => r.version).join(", v")}` : ""),
    after: { status: "PUBLISHED", summary: result.summary },
  });

  return { rosterId, validation: result, archived: superseded.map((r) => r.id) };
}

/**
 * Apply one manual cell edit, then re-validate.
 *
 * The edit is always saved - an ops manager who knows something the data does
 * not should not be blocked by the tool - but the response carries every issue
 * the edit introduced, and the roster cannot be published while any of them is
 * a hard violation.
 */
export async function applyManualEdit(
  rosterId: string,
  edit: {
    employeeId: string;
    date: string;
    dayType: DayType;
    shiftId?: string | null;
    brandProcessIds: string[];
    note?: string | null;
  },
) {
  const roster = await prisma.roster.findUnique({ where: { id: rosterId } });
  if (!roster) throw notFound("Roster");
  if (roster.status === "PUBLISHED") {
    throw conflict(
      "A published roster cannot be edited in place. Create a revision first so the " +
        "published version stays on record.",
    );
  }
  if (roster.status === "ARCHIVED") {
    throw conflict("Archived versions are read-only.");
  }
  if (!edit.date.startsWith(roster.month)) {
    throw badRequest(`${edit.date} is outside this roster's month (${roster.month}).`);
  }

  const before = await prisma.rosterDay.findUnique({
    where: { rosterId_employeeId_date: { rosterId, employeeId: edit.employeeId, date: edit.date } },
    include: { assignments: true },
  });

  const working = edit.dayType === "WORK";
  const brandProcessIds = working ? [...new Set(edit.brandProcessIds)] : [];
  if (brandProcessIds.length > 0) {
    const found = await prisma.brandProcess.count({ where: { id: { in: brandProcessIds } } });
    if (found !== brandProcessIds.length) {
      throw badRequest("One of the selected brand processes no longer exists.");
    }
  }

  // Which of these is the employee actually assigned to? Anything else they
  // are covering is a backfill, and the roster has to say so.
  const standing = await prisma.assignment.findMany({
    where: { employeeId: edit.employeeId, brandProcessId: { in: brandProcessIds } },
    select: { brandProcessId: true, effectiveFrom: true, effectiveTo: true },
  });
  const isStanding = new Set(
    standing
      .filter((a) => a.effectiveFrom <= edit.date && (!a.effectiveTo || a.effectiveTo >= edit.date))
      .map((a) => a.brandProcessId),
  );

  const day = await prisma.rosterDay.upsert({
    where: { rosterId_employeeId_date: { rosterId, employeeId: edit.employeeId, date: edit.date } },
    create: {
      rosterId,
      employeeId: edit.employeeId,
      date: edit.date,
      dayType: edit.dayType,
      shiftId: working ? (edit.shiftId ?? null) : null,
      isManualOverride: true,
      note: edit.note ?? null,
    },
    update: {
      dayType: edit.dayType,
      shiftId: working ? (edit.shiftId ?? null) : null,
      isManualOverride: true,
      note: edit.note ?? null,
    },
  });

  await prisma.rosterAssignment.deleteMany({ where: { rosterDayId: day.id } });
  if (brandProcessIds.length > 0) {
    await prisma.rosterAssignment.createMany({
      data: brandProcessIds.map((brandProcessId) => ({
        rosterDayId: day.id,
        brandProcessId,
        isBackfill: !isStanding.has(brandProcessId),
        isManualOverride: true,
      })),
    });
  }

  const { result } = await revalidate(rosterId, "manual-edit");

  // What the manager most needs to see is what THIS edit caused. That is not
  // just issues tagged with their employee: dropping somebody from a desk
  // produces a coverage issue tagged with the brand-process and no employee at
  // all. So the brand-processes they were on before the edit count as related
  // too, and hard findings come first.
  const touchedBps = new Set<string>([
    ...(before?.assignments.map((a) => a.brandProcessId) ?? []),
    ...brandProcessIds,
  ]);
  const rank = { HARD: 0, SOFT: 1, INFO: 2 } as const;
  const related = result.issues
    .filter((i) => {
      const sameDate = !i.date || i.date === edit.date;
      if (!sameDate) return false;
      return (
        i.employeeId === edit.employeeId ||
        (i.brandProcessId != null && touchedBps.has(i.brandProcessId))
      );
    })
    .sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code));

  await writeAudit({
    action: "MANUAL_EDIT",
    entityType: "roster",
    entityId: rosterId,
    summary:
      `Manual edit: ${edit.date} set to ${edit.dayType}` +
      (brandProcessIds.length ? ` covering ${brandProcessIds.length} process(es)` : "") +
      (result.isValid ? "" : ` - roster now has ${result.hardCount} hard violation(s)`),
    before: before
      ? {
          dayType: before.dayType,
          shiftId: before.shiftId,
          brandProcessIds: before.assignments.map((a) => a.brandProcessId),
        }
      : null,
    after: { dayType: edit.dayType, shiftId: edit.shiftId ?? null, brandProcessIds },
  });

  return {
    day,
    validation: result,
    /** Issues the manager most likely caused, surfaced first. */
    relatedIssues: related,
    publishable: result.isValid,
  };
}

/**
 * Create the next version of a roster, keeping manual edits.
 *
 * Regeneration after a change (someone went on leave, a client added a
 * Saturday) must not silently throw away decisions a human already made, so
 * every manually overridden day is pinned and the engine schedules around it.
 */
export async function regenerate(rosterId: string, opts: { keepManualEdits?: boolean } = {}) {
  const parent = await prisma.roster.findUnique({
    where: { id: rosterId },
    include: { days: { where: { isManualOverride: true }, include: { assignments: true } } },
  });
  if (!parent) throw notFound("Roster");

  const keep = opts.keepManualEdits !== false;
  const pinned: RosterDayPlan[] = keep
    ? parent.days.map((d) => ({
        employeeId: d.employeeId,
        date: d.date,
        dayType: d.dayType as DayType,
        shiftId: d.shiftId,
        assignments: d.assignments.map((a) => ({
          brandProcessId: a.brandProcessId,
          isBackfill: a.isBackfill,
          isManualOverride: true,
        })),
        isManualOverride: true,
        note: d.note,
      }))
    : [];

  const ctx = await contextFor(parent.month, JSON.parse(parent.configJson || "{}"));
  const generated = generateRoster(ctx, { pinned });
  const versions = await prisma.roster.count({ where: { month: parent.month } });
  const roster = await persistRoster({
    month: parent.month,
    name: parent.name,
    version: versions + 1,
    parentRosterId: parent.id,
    notes: parent.notes,
    generated,
  });

  const { result } = await revalidate(roster.id, "regeneration");
  await writeAudit({
    action: "REGENERATE",
    entityType: "roster",
    entityId: roster.id,
    summary:
      `Regenerated ${parent.name} as v${roster.version} from v${parent.version}` +
      (keep ? `, keeping ${pinned.length} manual edit(s)` : ", discarding manual edits") +
      ` - ${result.hardCount} hard finding(s)`,
    before: { version: parent.version, rosterId: parent.id },
    after: { version: roster.version, rosterId: roster.id, stats: generated.stats },
  });

  return { roster, generated, validation: result, pinnedCount: pinned.length };
}

/** Make an older version current again, after re-checking that it is still valid. */
export async function rollback(targetRosterId: string) {
  const target = await prisma.roster.findUnique({ where: { id: targetRosterId } });
  if (!target) throw notFound("Roster version");
  if (target.status === "PUBLISHED") throw conflict("That version is already the published one.");

  const { result } = await revalidate(targetRosterId, "rollback-check");
  if (!result.isValid) {
    throw conflict(
      `This version cannot be made current: re-checking it against today's leave, holiday ` +
        `and assignment data found ${result.hardCount} hard violation(s). Either the ` +
        `underlying data has changed since it was generated, or this version was never ` +
        `valid. Open it in the Conflict Centre to see which.`,
      { hardCount: result.hardCount },
    );
  }

  const current = await prisma.roster.findMany({
    where: { month: target.month, status: "PUBLISHED" },
  });
  await prisma.$transaction([
    ...current.map((r) =>
      prisma.roster.update({ where: { id: r.id }, data: { status: "ARCHIVED" } }),
    ),
    prisma.roster.update({
      where: { id: targetRosterId },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
        publishedBy: process.env.OPS_ACTOR_NAME ?? "ops.manager",
      },
    }),
  ]);

  await writeAudit({
    action: "ROLLBACK",
    entityType: "roster",
    entityId: targetRosterId,
    summary:
      `Rolled back to v${target.version} of ${target.name}` +
      (current.length ? `, archiving v${current.map((r) => r.version).join(", v")}` : ""),
    before: { published: current.map((r) => ({ id: r.id, version: r.version })) },
    after: { published: { id: target.id, version: target.version } },
  });

  return { rosterId: targetRosterId, validation: result, archived: current.map((r) => r.id) };
}

/** The roster the rest of the app should show for a month, if there is one. */
export async function currentRosterId(month: string): Promise<string | null> {
  const published = await prisma.roster.findFirst({
    where: { month, status: "PUBLISHED" },
    orderBy: { version: "desc" },
    select: { id: true },
  });
  if (published) return published.id;
  const draft = await prisma.roster.findFirst({
    where: { month },
    orderBy: [{ version: "desc" }],
    select: { id: true },
  });
  return draft?.id ?? null;
}

/** Resolve `?rosterId=` or `?month=` to a snapshot plus its context. */
export async function resolveSnapshot(args: { rosterId?: string | null; month?: string | null }) {
  let rosterId = args.rosterId ?? null;
  if (!rosterId) {
    if (!args.month) throw badRequest("Provide either a `rosterId` or a `month`.");
    rosterId = await currentRosterId(args.month);
    if (!rosterId) {
      throw notFound(`A roster for ${monthLabel(args.month)}`);
    }
  }
  const roster = await prisma.roster.findUnique({ where: { id: rosterId } });
  if (!roster) throw notFound("Roster");
  const snapshot = await loadRosterSnapshot(rosterId);
  if (!snapshot) throw notFound("Roster");
  const ctx = await contextFor(roster.month, JSON.parse(roster.configJson || "{}"));
  return { roster, snapshot: snapshot as RosterSnapshot, ctx };
}

function chunked<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Split stored infeasibilities into the ones that stop a roster being valid
 * and the ones that are satisfiable but only by deviating from something.
 *
 * The UI shows these in different places - blockers in the Conflict Centre,
 * warnings as advisories - so the split happens once, here.
 */
export function splitInfeasibilities(json: string | unknown[]) {
  const all = (
    typeof json === "string" ? JSON.parse(json || "[]") : json
  ) as { severity?: string }[];
  return {
    all,
    blockers: all.filter((i) => i.severity !== "WARNING"),
    warnings: all.filter((i) => i.severity === "WARNING"),
  };
}
