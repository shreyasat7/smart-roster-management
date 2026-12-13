import { describe, expect, it } from "vitest";
import { generateRoster } from "@/core/engine/generate";
import { validateRoster } from "@/core/validation/validate";
import { assignment, brandProcess, buildCtx, employee, MONTH } from "./fixtures";

describe("engine smoke", () => {
  it("produces a complete, valid roster for a simple two-person brand", () => {
    const ctx = buildCtx({
      employees: [employee("e1"), employee("e2")],
      brandProcesses: [brandProcess("bp1", { calendarType: "ALL_DAYS_365" })],
      assignments: [assignment("e1", "bp1"), assignment("e2", "bp1")],
    });

    const roster = generateRoster(ctx);
    const result = validateRoster(ctx, { month: roster.month, days: roster.days });

    expect(roster.month).toBe(MONTH);
    // one row per employee per day
    expect(roster.days.length).toBe(2 * 31);
    expect(roster.feasible).toBe(true);
    expect(result.hardCount).toBe(0);
    expect(result.summary.coveragePct).toBe(100);
  });

  it("is deterministic: identical inputs give byte-identical output", () => {
    const make = () =>
      buildCtx({
        employees: [employee("e1"), employee("e2"), employee("e3")],
        brandProcesses: [
          brandProcess("bp1", { calendarType: "ALL_DAYS_365" }),
          brandProcess("bp2", { brandId: "brand-2", processId: "proc-acc" }),
        ],
        assignments: [
          assignment("e1", "bp1"),
          assignment("e2", "bp1"),
          assignment("e3", "bp2"),
        ],
      });

    const a = generateRoster(make());
    const b = generateRoster(make());
    expect(JSON.stringify(a.days)).toBe(JSON.stringify(b.days));
  });
});
