import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { teardown } from "./setup.integration";

/**
 * The publish gate, end to end against a real database.
 *
 * The brief's hardest requirement is that a roster is independently validated
 * before it can be published. These tests prove it by breaking a roster after
 * it was generated and showing that publishing is then refused.
 */

// Imported lazily so the test database URL is set before Prisma connects.
type Svc = typeof import("@/server/rosterService");
let svc: Svc;
let prisma: typeof import("@/server/db").prisma;

const MONTH = "2026-03";

beforeAll(async () => {
  svc = await import("@/server/rosterService");
  prisma = (await import("@/server/db")).prisma;
});

afterAll(async () => {
  await prisma.$disconnect();
  teardown();
});

describe("publish gate", () => {
  it("generates a feasible roster from the seeded data and publishes it", async () => {
    const { roster, generated, validation } = await svc.generateAndStore({ month: MONTH });

    expect(generated.feasible).toBe(true);
    expect(validation.hardCount).toBe(0);
    expect(validation.summary.coveragePct).toBe(100);

    const published = await svc.publish(roster.id, "Signed off in tests");
    expect(published.rosterId).toBe(roster.id);
    expect(published.validation.hardCount).toBe(0);

    const stored = await prisma.roster.findUnique({ where: { id: roster.id } });
    expect(stored!.status).toBe("PUBLISHED");
    expect(stored!.publishedAt).toBeTruthy();
  });

  it("refuses to publish the same version twice", async () => {
    const current = await svc.currentRosterId(MONTH);
    await expect(svc.publish(current!)).rejects.toThrow(/already published/i);
  });

  it("refuses to edit a published roster in place", async () => {
    const current = await svc.currentRosterId(MONTH);
    const day = await prisma.rosterDay.findFirst({ where: { rosterId: current! } });
    await expect(
      svc.applyManualEdit(current!, {
        employeeId: day!.employeeId,
        date: day!.date,
        dayType: "WEEKLY_OFF",
        brandProcessIds: [],
      }),
    ).rejects.toThrow(/cannot be edited in place/i);
  });

  it("blocks publishing a draft that a manual edit has broken", async () => {
    // A fresh draft, then a change that strands a client process: the sole
    // owner of a desk is marked unavailable on a day it is open.
    const { roster } = await svc.generateAndStore({ month: MONTH, name: "Draft under test" });

    // Find a day where somebody is the only person on a brand-process.
    const days = await prisma.rosterDay.findMany({
      where: { rosterId: roster.id, dayType: "WORK" },
      include: { assignments: true },
      orderBy: [{ date: "asc" }, { employeeId: "asc" }],
    });

    const counts = new Map<string, number>();
    for (const d of days) {
      for (const a of d.assignments) {
        const key = `${d.date}|${a.brandProcessId}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const victim = days.find((d) =>
      d.assignments.some((a) => (counts.get(`${d.date}|${a.brandProcessId}`) ?? 0) === 1),
    );
    expect(victim).toBeDefined();

    const edited = await svc.applyManualEdit(roster.id, {
      employeeId: victim!.employeeId,
      date: victim!.date,
      dayType: "UNAVAILABLE",
      brandProcessIds: [],
      note: "Called away",
    });

    // The edit is accepted - a manager is allowed to record reality - but the
    // consequence is reported straight away.
    expect(edited.validation.hardCount).toBeGreaterThan(0);
    expect(edited.validation.isValid).toBe(false);

    await expect(svc.publish(roster.id)).rejects.toThrow(/Publishing is blocked/i);
  });

  it("keeps the manual edit when the month is regenerated, and can then publish", async () => {
    const drafts = await prisma.roster.findMany({
      where: { month: MONTH, status: "DRAFT" },
      orderBy: { version: "desc" },
    });
    const broken = drafts[0];

    const regenerated = await svc.regenerate(broken.id, { keepManualEdits: true });

    // The pinned edit survives...
    const pinned = await prisma.rosterDay.count({
      where: { rosterId: regenerated.roster.id, isManualOverride: true },
    });
    expect(pinned).toBeGreaterThan(0);

    // ...and the engine found cover around it, so the month is publishable.
    expect(regenerated.validation.hardCount).toBe(0);
    const published = await svc.publish(regenerated.roster.id);
    expect(published.validation.hardCount).toBe(0);
    const stored = await prisma.roster.findUnique({ where: { id: regenerated.roster.id } });
    expect(stored!.status).toBe("PUBLISHED");

    // Publishing archived the previously published version rather than
    // deleting it.
    const archived = await prisma.roster.count({ where: { month: MONTH, status: "ARCHIVED" } });
    expect(archived).toBeGreaterThan(0);
  });

  it("re-validates an archived version before rolling back to it", async () => {
    const archived = await prisma.roster.findFirst({
      where: { month: MONTH, status: "ARCHIVED" },
      orderBy: { version: "asc" },
    });
    expect(archived).toBeDefined();

    const rolled = await svc.rollback(archived!.id);
    expect(rolled.validation.hardCount).toBe(0);
    const stored = await prisma.roster.findUnique({ where: { id: archived!.id } });
    expect(stored!.status).toBe("PUBLISHED");
  });

  it("records every one of those actions in the change history", async () => {
    const actions = await prisma.auditLog.findMany({
      where: { entityType: "roster" },
      select: { action: true },
    });
    const kinds = new Set(actions.map((a) => a.action));
    expect(kinds.has("GENERATE")).toBe(true);
    expect(kinds.has("PUBLISH")).toBe(true);
    expect(kinds.has("MANUAL_EDIT")).toBe(true);
    expect(kinds.has("ROLLBACK")).toBe(true);
  });
});
