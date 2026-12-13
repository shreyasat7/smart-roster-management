import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { handler, notFound, query } from "@/server/http";
import type { RouteCtx } from "@/server/crud";

/**
 * CSV export of a roster, for the spreadsheet-based handover ops teams
 * actually use. `?layout=grid` gives one row per employee and one column per
 * day; the default `long` layout gives one row per employee-day-assignment,
 * which is what pivots well.
 */
export const GET = handler(async (req, ctx: RouteCtx) => {
  const { id } = await ctx.params;
  const layout = query(req).get("layout") === "grid" ? "grid" : "long";

  const roster = await prisma.roster.findUnique({
    where: { id },
    include: {
      days: {
        orderBy: [{ employeeId: "asc" }, { date: "asc" }],
        include: {
          employee: { select: { empCode: true, name: true, pod: { select: { name: true } } } },
          shift: { select: { code: true, name: true } },
          assignments: {
            include: {
              brandProcess: {
                include: { brand: { select: { code: true } }, process: { select: { code: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!roster) throw notFound("Roster");

  const rows: string[][] = [];
  if (layout === "grid") {
    const dates = [...new Set(roster.days.map((d) => d.date))].sort();
    rows.push(["Emp code", "Name", "Pod", ...dates]);
    const byEmp = new Map<string, typeof roster.days>();
    for (const d of roster.days) {
      const list = byEmp.get(d.employeeId) ?? [];
      list.push(d);
      byEmp.set(d.employeeId, list);
    }
    for (const days of byEmp.values()) {
      const first = days[0];
      const byDate = new Map(days.map((d) => [d.date, d]));
      rows.push([
        first.employee.empCode,
        first.employee.name,
        first.employee.pod.name,
        ...dates.map((date) => {
          const d = byDate.get(date);
          if (!d) return "";
          if (d.dayType !== "WORK") return d.dayType;
          const work = d.assignments
            .map((a) => `${a.brandProcess.brand.code}/${a.brandProcess.process.code}`)
            .sort()
            .join(" + ");
          return work || "WORK (unassigned)";
        }),
      ]);
    }
  } else {
    rows.push([
      "Date", "Emp code", "Name", "Pod", "Day type", "Shift",
      "Brand", "Process", "Backfill", "Manual override", "Note",
    ]);
    for (const d of roster.days) {
      const base = [
        d.date, d.employee.empCode, d.employee.name, d.employee.pod.name,
        d.dayType, d.shift?.code ?? "",
      ];
      if (d.assignments.length === 0) {
        rows.push([...base, "", "", "", d.isManualOverride ? "yes" : "", d.note ?? ""]);
        continue;
      }
      for (const a of d.assignments) {
        rows.push([
          ...base,
          a.brandProcess.brand.code,
          a.brandProcess.process.code,
          a.isBackfill ? "yes" : "",
          a.isManualOverride || d.isManualOverride ? "yes" : "",
          d.note ?? "",
        ]);
      }
    }
  }

  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  const filename = `roster-${roster.month}-v${roster.version}-${layout}.csv`;
  // A BOM so Excel opens the file as UTF-8 rather than mangling names.
  return new NextResponse("\ufeff" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
});

/** Quote anything that could break a cell, and neutralise formula injection. */
function csvCell(value: string): string {
  const v = value ?? "";
  const risky = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(risky) ? `"${risky.replace(/"/g, '""')}"` : risky;
}
