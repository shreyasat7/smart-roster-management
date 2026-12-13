"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, Dot, EmptyState, Field, Input,
  LoadingBlock, PageHeader, Select, SeverityBadge, StatTile, Table, Td, Th, Tr, toast,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useAction, useFetch, useMonth } from "@/lib/hooks";
import { formatDateLong, monthDates, monthLabel, plural } from "@/lib/format";
import type {
  BlastRadiusReport, Reference, RosterListItem, ValidationIssue, ValidationSummary,
} from "@/lib/types";

/**
 * What-if simulator and blast-radius analysis.
 *
 * The simulator runs the production engine on a copy of the data, so the
 * preview is exactly what committing the change would produce rather than an
 * estimate. Nothing is written to the live tables.
 */

type ChangeKind =
  | "EMPLOYEE_UNAVAILABLE" | "LEAVE_REQUEST" | "COVERAGE_REQUIREMENT"
  | "CALENDAR_CHANGE" | "ADD_ASSIGNMENT" | "REMOVE_ASSIGNMENT";

interface SimResult {
  scenarioId: string | null;
  baseRosterId: string;
  month: string;
  headline: string;
  verdict: "SAFE" | "DEGRADED" | "BREAKS_COVERAGE";
  diff: {
    employeesAffected: { employeeId: string; name: string; daysChanged: { date: string; from: string; to: string }[] }[];
    coverage: {
      baseGapCells: number; scenarioGapCells: number; delta: number;
      newlyBrokenCells: { brandProcessId: string; date: string; brandName: string; processName: string }[];
      newlyFixedCells: { brandProcessId: string; date: string; brandName: string; processName: string }[];
    };
    validation: { baseHard: number; scenarioHard: number; baseSoft: number; scenarioSoft: number };
    fairness: { baseSpread: number; scenarioSpread: number; baseGini: number; scenarioGini: number };
  };
  base: { isValid: boolean; hardCount: number; softCount: number; summary: ValidationSummary };
  scenario: {
    feasible: boolean; isValid: boolean; hardCount: number; softCount: number;
    summary: ValidationSummary; issues: ValidationIssue[];
  };
}

const VERDICT = {
  SAFE: { tone: "good" as const, label: "Safe to proceed" },
  DEGRADED: { tone: "warn" as const, label: "Coverage holds, people pay" },
  BREAKS_COVERAGE: { tone: "bad" as const, label: "Breaks client coverage" },
};

export default function SimulatorPage() {
  const [month] = useMonth();
  const reference = useFetch<Reference>("/reference");
  const list = useFetch<{ items: RosterListItem[] }>(`/rosters?month=${month}`, [month]);
  const activeId = useMemo(() => {
    const items = list.data?.items ?? [];
    return items.find((r) => r.status === "PUBLISHED")?.id ?? items[0]?.id ?? null;
  }, [list.data]);

  const [kind, setKind] = useState<ChangeKind>("EMPLOYEE_UNAVAILABLE");
  const [employeeId, setEmployeeId] = useState("");
  const [brandProcessId, setBrandProcessId] = useState("");
  const [startDate, setStartDate] = useState(`${month}-01`);
  const [endDate, setEndDate] = useState(`${month}-01`);
  const [minStaff, setMinStaff] = useState("2");
  const [calendarType, setCalendarType] = useState("ALL_DAYS_365");
  const [name, setName] = useState("");
  const [result, setResult] = useState<SimResult | null>(null);
  const [radius, setRadius] = useState<BlastRadiusReport | null>(null);
  const { busy, run } = useAction();

  const dates = useMemo(() => monthDates(month), [month]);

  const buildChange = () => {
    switch (kind) {
      case "EMPLOYEE_UNAVAILABLE": {
        const span = dates.filter((d) => d >= startDate && d <= endDate);
        return { kind, employeeId, dates: span.length ? span : [startDate] };
      }
      case "LEAVE_REQUEST":
        return { kind, employeeId, startDate, endDate, leaveType: "PLANNED" };
      case "COVERAGE_REQUIREMENT":
        return { kind, brandProcessId, minStaffPerDay: Number(minStaff) };
      case "CALENDAR_CHANGE":
        return { kind, brandProcessId, calendarType };
      case "ADD_ASSIGNMENT":
      case "REMOVE_ASSIGNMENT":
        return { kind, employeeId, brandProcessId };
    }
  };

  const valid =
    (["EMPLOYEE_UNAVAILABLE", "LEAVE_REQUEST"].includes(kind) && employeeId) ||
    (["COVERAGE_REQUIREMENT", "CALENDAR_CHANGE"].includes(kind) && brandProcessId) ||
    (["ADD_ASSIGNMENT", "REMOVE_ASSIGNMENT"].includes(kind) && employeeId && brandProcessId);

  const simulate = (save: boolean) =>
    run(
      () =>
        api.post<SimResult>("/simulate", {
          month, save, name: name.trim() || undefined, changes: [buildChange()],
        }),
      {
        onSuccess: (r) => {
          setResult(r);
          setRadius(null);
          toast(
            r.verdict === "BREAKS_COVERAGE"
              ? "Simulated: this change would break client coverage."
              : r.verdict === "DEGRADED"
                ? "Simulated: coverage holds, but the team absorbs a cost."
                : "Simulated: the roster absorbs this change safely.",
            VERDICT[r.verdict].tone,
          );
        },
        onError: (e) => toast(e.message, "bad"),
      },
    );

  const checkRadius = () =>
    run(
      () => {
        const span = dates.filter((d) => d >= startDate && d <= endDate);
        return api.get<BlastRadiusReport>(
          `/rosters/${activeId}/blast-radius?employeeId=${employeeId}&dates=${(span.length ? span : [startDate]).join(",")}`,
        );
      },
      { onSuccess: (r) => { setRadius(r); setResult(null); }, onError: (e) => toast(e.message, "bad") },
    );

  if (list.loading || reference.loading) return <LoadingBlock label="Loading" />;
  const ref = reference.data;
  if (!ref) return <Callout tone="bad" title="Could not load reference data" />;

  if (!activeId) {
    return (
      <>
        <PageHeader title="What-if simulator" />
        <Card>
          <EmptyState
            title={`No roster exists for ${monthLabel(month)}`}
            description="A simulation compares a proposed change against the roster currently in force, so there has to be one first."
            action={
              <Link href={`/roster?month=${month}`}>
                <Button variant="primary">Generate a roster</Button>
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  const peopleKind = ["EMPLOYEE_UNAVAILABLE", "LEAVE_REQUEST", "ADD_ASSIGNMENT", "REMOVE_ASSIGNMENT"].includes(kind);
  const bpKind = ["COVERAGE_REQUIREMENT", "CALENDAR_CHANGE", "ADD_ASSIGNMENT", "REMOVE_ASSIGNMENT"].includes(kind);
  const dateKind = ["EMPLOYEE_UNAVAILABLE", "LEAVE_REQUEST"].includes(kind);

  return (
    <>
      <PageHeader
        title="What-if simulator"
        description="Test a change before you make it. The simulation runs the real scheduling engine on a copy of the data, so what you see is what committing the change would actually produce."
      />

      <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
        <Card>
          <CardHeader title="Propose a change" description="Nothing is saved to the live data." />
          <div className="mt-4 grid gap-3.5">
            <Field label="What is changing" required>
              <Select
                value={kind}
                onChange={(v) => { setKind(v as ChangeKind); setResult(null); setRadius(null); }}
                options={[
                  { value: "EMPLOYEE_UNAVAILABLE", label: "Someone becomes unavailable" },
                  { value: "LEAVE_REQUEST", label: "Approve a leave request" },
                  { value: "REMOVE_ASSIGNMENT", label: "Remove an assignment" },
                  { value: "ADD_ASSIGNMENT", label: "Add an assignment" },
                  { value: "COVERAGE_REQUIREMENT", label: "Client changes required staffing" },
                  { value: "CALENDAR_CHANGE", label: "Client changes operating days" },
                ]}
              />
            </Field>

            {peopleKind && (
              <Field label="Employee" required>
                <Select
                  value={employeeId}
                  onChange={setEmployeeId}
                  placeholder="Choose an employee"
                  options={ref.employees.map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` }))}
                />
              </Field>
            )}

            {bpKind && (
              <Field label="Client process" required>
                <Select
                  value={brandProcessId}
                  onChange={setBrandProcessId}
                  placeholder="Choose a client process"
                  options={ref.brandProcesses
                    .filter((bp) => bp.active)
                    .map((bp) => ({ value: bp.id, label: `${bp.brand.name} / ${bp.process.name}` }))
                    .sort((a, b) => a.label.localeCompare(b.label))}
                />
              </Field>
            )}

            {dateKind && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="From" required>
                  <Input type="date" value={startDate} onChange={(v) => { setStartDate(v); if (v > endDate) setEndDate(v); }} min={dates[0]} max={dates[dates.length - 1]} />
                </Field>
                <Field label="To" required>
                  <Input type="date" value={endDate} onChange={setEndDate} min={startDate} max={dates[dates.length - 1]} />
                </Field>
              </div>
            )}

            {kind === "COVERAGE_REQUIREMENT" && (
              <Field label="New minimum staff per operating day" required>
                <Input type="number" value={minStaff} onChange={setMinStaff} min={0} max={20} />
              </Field>
            )}

            {kind === "CALENDAR_CHANGE" && (
              <Field label="New operating calendar" required>
                <Select
                  value={calendarType}
                  onChange={setCalendarType}
                  options={[
                    { value: "ALL_DAYS_365", label: "Every day, holidays included" },
                    { value: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", label: "Daily, closed on holidays" },
                    { value: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", label: "Closed Sundays and holidays" },
                    { value: "WEEKDAYS_ONLY", label: "Monday to Friday" },
                  ]}
                />
              </Field>
            )}

            <Field label="Scenario name" hint="Only needed if you want to save the result.">
              <Input value={name} onChange={setName} placeholder="e.g. Ananya emergency leave" />
            </Field>

            <div className="flex flex-wrap gap-2 border-t pt-3.5">
              <Button variant="primary" onClick={() => void simulate(false)} busy={busy} disabled={!valid}>
                Run simulation
              </Button>
              <Button onClick={() => void simulate(true)} busy={busy} disabled={!valid || !name.trim()}>
                Run and save
              </Button>
              {kind === "EMPLOYEE_UNAVAILABLE" && (
                <Button variant="ghost" onClick={checkRadius} busy={busy} disabled={!employeeId}>
                  Blast radius only
                </Button>
              )}
            </div>
            <p className="text-[12px] leading-relaxed text-ink-3">
              <strong>Blast radius</strong> answers &ldquo;what does this person hold up?&rdquo; without
              rescheduling. <strong>Run simulation</strong> reschedules the whole month and tells you
              whether the team can actually absorb it.
            </p>
          </div>
        </Card>

        <div className="min-w-0">
          {!result && !radius && (
            <Card>
              <EmptyState
                title="No simulation yet"
                description="Choose a change on the left and run it. The result compares the proposed month against the roster in force, cell by cell."
              />
            </Card>
          )}

          {radius && <BlastRadiusPanel report={radius} />}

          {result && (
            <>
              <Callout tone={VERDICT[result.verdict].tone} title={VERDICT[result.verdict].label}>
                {result.headline}
              </Callout>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile
                  label="Uncovered client-days"
                  value={`${result.diff.coverage.baseGapCells} → ${result.diff.coverage.scenarioGapCells}`}
                  tone={result.diff.coverage.delta > 0 ? "bad" : result.diff.coverage.delta < 0 ? "good" : "neutral"}
                  sub={result.diff.coverage.delta === 0 ? "No change to client cover" : `${result.diff.coverage.delta > 0 ? "+" : ""}${result.diff.coverage.delta}`}
                />
                <StatTile
                  label="Hard violations"
                  value={`${result.diff.validation.baseHard} → ${result.diff.validation.scenarioHard}`}
                  tone={result.diff.validation.scenarioHard > result.diff.validation.baseHard ? "bad" : "good"}
                  sub="Rules that make a roster unpublishable"
                />
                <StatTile
                  label="Soft trade-offs"
                  value={`${result.diff.validation.baseSoft} → ${result.diff.validation.scenarioSoft}`}
                  tone={result.diff.validation.scenarioSoft > result.diff.validation.baseSoft ? "warn" : "good"}
                  sub="Preferences bent to keep clients covered"
                />
                <StatTile
                  label="People affected"
                  value={result.diff.employeesAffected.length}
                  tone="info"
                  sub="Whose schedule would change"
                />
              </div>

              {result.diff.coverage.newlyBrokenCells.length > 0 && (
                <Card className="mt-4">
                  <CardHeader
                    title="Client-days that would lose cover"
                    description="These are covered today and would not be after this change."
                  />
                  <div className="mt-3">
                    <Table>
                      <thead>
                        <tr>
                          <Th width={170}>Date</Th>
                          <Th>Client process</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.diff.coverage.newlyBrokenCells.map((c, i) => (
                          <Tr key={i}>
                            <Td className="nums">{formatDateLong(c.date)}</Td>
                            <Td className="text-ink">
                              {c.brandName} <span className="text-ink-4">/ {c.processName}</span>
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </Card>
              )}

              {result.scenario.issues.length > 0 && (
                <Card className="mt-4">
                  <CardHeader
                    title="What the validator would say"
                    description="Hard findings on the simulated roster, explained."
                  />
                  <ul className="mt-3 space-y-2">
                    {result.scenario.issues.slice(0, 12).map((i, n) => (
                      <li key={n} className="rounded-md border p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityBadge severity={i.severity} />
                          <span className="text-[13px] font-medium text-ink">{i.title}</span>
                        </div>
                        <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">{i.explanation}</p>
                        {i.recommendation && (
                          <p className="mt-1.5 rounded-sm bg-canvas px-2.5 py-1.5 text-[12px] text-ink-2">
                            {i.recommendation}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              {result.diff.employeesAffected.length > 0 && (
                <Card className="mt-4">
                  <CardHeader
                    title="Whose month changes"
                    description="Rescheduling to absorb a change moves other people too. This is who, and by how much."
                  />
                  <div className="mt-3">
                    <Table>
                      <thead>
                        <tr>
                          <Th>Employee</Th>
                          <Th align="right" width={110}>Days changed</Th>
                          <Th>Examples</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.diff.employeesAffected.slice(0, 20).map((e) => (
                          <Tr key={e.employeeId}>
                            <Td className="text-ink">{e.name}</Td>
                            <Td align="right">{e.daysChanged.length}</Td>
                            <Td className="text-[12px] text-ink-3">
                              {e.daysChanged.slice(0, 3).map((d) => `${d.date.slice(8)} ${d.from}→${d.to}`).join(", ")}
                              {e.daysChanged.length > 3 && ` +${e.daysChanged.length - 3} more`}
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function BlastRadiusPanel({ report }: { report: BlastRadiusReport }) {
  const tone = report.summary.critical > 0 ? "bad" : report.summary.degraded > 0 ? "warn" : "good";
  return (
    <>
      <Callout tone={tone} title={`Blast radius: ${report.employeeName}`}>
        {report.headline}
      </Callout>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="No cover available" value={report.summary.critical} tone={report.summary.critical ? "bad" : "good"} sub="Client loses the day entirely" />
        <StatTile label="Needs a backup" value={report.summary.degraded} tone={report.summary.degraded ? "warn" : "good"} sub="Someone trained can step in" />
        <StatTile label="Absorbed" value={report.summary.absorbed} tone="good" sub="Colleagues already cover it" />
      </div>
      {report.cells.length === 0 ? (
        <Card className="mt-4">
          <EmptyState title="Nothing depends on this person over these dates" />
        </Card>
      ) : (
        <Card className="mt-4">
          <CardHeader title="Affected client-days" description="What this person is holding up, day by day." />
          <div className="mt-3">
            <Table>
              <thead>
                <tr>
                  <Th width={150}>Date</Th>
                  <Th>Client process</Th>
                  <Th width={130}>Impact</Th>
                  <Th>Why</Th>
                </tr>
              </thead>
              <tbody>
                {report.cells.map((c, i) => (
                  <Tr key={i}>
                    <Td className="nums">{formatDateLong(c.date)}</Td>
                    <Td className="text-ink">
                      {c.brandName} <span className="text-ink-4">/ {c.processName}</span>
                      {c.brandTier === "ENTERPRISE" && <Badge tone="accent" className="ml-1.5">Enterprise</Badge>}
                    </Td>
                    <Td>
                      <Badge tone={c.severity === "CRITICAL" ? "bad" : c.severity === "DEGRADED" ? "warn" : "good"}>
                        <Dot tone={c.severity === "CRITICAL" ? "bad" : c.severity === "DEGRADED" ? "warn" : "good"} />
                        {c.severity === "CRITICAL" ? "No cover" : c.severity === "DEGRADED" ? "Needs backup" : "Absorbed"}
                      </Badge>
                    </Td>
                    <Td className="text-[12px]">{c.explanation}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>
      )}
    </>
  );
}
