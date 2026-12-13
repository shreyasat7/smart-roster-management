"use client";

import clsx from "clsx";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, EmptyState, LoadingBlock, Meter,
  PageHeader, Select, StatTile, Table, Td, Th, Tr,
} from "@/components/ui";
import { useFetch, useMonth, useParam } from "@/lib/hooks";
import { dayListLabel, monthLabel, pct, plural } from "@/lib/format";
import type { EmployeeFairness, FairnessReport, Reference, RosterListItem } from "@/lib/types";

/**
 * Workforce fairness analytics.
 *
 * Fairness here is a soft goal that client coverage always outranks, so the
 * honest thing to show is not a flattering average but where the load actually
 * fell and who is carrying the cost of keeping clients covered.
 */

type SortKey = keyof Pick<
  EmployeeFairness,
  "workDays" | "offDays" | "weekendWorkDays" | "longestRun" | "assignmentCount" | "backfillDays" | "utilisationPct"
>;

export default function AnalyticsPage() {
  const [month] = useMonth();
  const [rosterId, setRosterId] = useParam("roster");
  const [podFilter, setPodFilter] = useState("all");
  const [sort, setSort] = useState<SortKey>("workDays");

  const reference = useFetch<Reference>("/reference");
  const list = useFetch<{ items: RosterListItem[] }>(`/rosters?month=${month}`, [month]);
  const activeId = useMemo(() => {
    if (rosterId) return rosterId;
    const items = list.data?.items ?? [];
    return items.find((r) => r.status === "PUBLISHED")?.id ?? items[0]?.id ?? null;
  }, [rosterId, list.data]);

  const fairness = useFetch<FairnessReport>(activeId ? `/rosters/${activeId}/fairness` : null, [activeId]);

  const employees = useMemo(() => {
    const rows = fairness.data?.employees ?? [];
    return rows
      .filter((e) => podFilter === "all" || e.podId === podFilter)
      .sort((a, b) => (b[sort] as number) - (a[sort] as number) || a.name.localeCompare(b.name));
  }, [fairness.data, podFilter, sort]);

  const prefs = useMemo(
    () => new Map((reference.data?.employees ?? []).map((e) => [e.id, e])),
    [reference.data],
  );

  if (list.loading) return <LoadingBlock label="Loading" />;
  if (!activeId) {
    return (
      <>
        <PageHeader title="Workforce analytics" />
        <Card>
          <EmptyState
            title={`No roster exists for ${monthLabel(month)}`}
            description="Analytics describe how a roster treats the team, so there has to be one first."
            action={
              <Link href={`/roster?month=${month}`}>
                <Button variant="primary">Generate one</Button>
              </Link>
            }
          />
        </Card>
      </>
    );
  }
  if (fairness.loading && !fairness.data) return <LoadingBlock label="Computing analytics" />;
  const f = fairness.data;
  if (!f) return <Callout tone="bad" title="Could not compute analytics" />;
  const t = f.team;
  const maxWork = Math.max(...(f.employees.map((e) => e.workDays) ?? [1]), 1);

  return (
    <>
      <PageHeader
        title="Workforce analytics"
        description={`How the ${monthLabel(month)} roster treats the team. Client coverage is a hard constraint and fairness is not, so this page shows what that cost and who paid it.`}
        actions={
          (list.data?.items.length ?? 0) > 1 ? (
            <Select
              value={activeId}
              onChange={setRosterId}
              className="w-[210px]"
              options={(list.data?.items ?? []).map((r) => ({
                value: r.id, label: `v${r.version} - ${r.status.toLowerCase()}`,
              }))}
            />
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Working days"
          value={`${t.minWorkDays}-${t.maxWorkDays}`}
          tone={t.spreadWorkDays <= 4 ? "good" : "warn"}
          sub={`Mean ${t.meanWorkDays}, spread ${plural(t.spreadWorkDays, "day")}`}
        />
        <StatTile
          label="Load evenness"
          value={t.giniWorkDays.toFixed(3)}
          tone={t.giniWorkDays <= 0.08 ? "good" : t.giniWorkDays <= 0.15 ? "warn" : "bad"}
          sub="Gini coefficient; 0 means everyone works the same number of days"
        />
        <StatTile
          label="Preferred offs met"
          value={pct(t.preferenceSatisfactionPct, 1)}
          tone={t.preferenceSatisfactionPct >= 60 ? "good" : "warn"}
          sub="Of days falling on someone's requested weekly-off weekday"
        />
        <StatTile
          label="Over their run limit"
          value={t.employeesOverConsecutiveLimit}
          tone={t.employeesOverConsecutiveLimit === 0 ? "good" : "warn"}
          sub="People working a longer unbroken stretch than their limit allows"
        />
      </div>

      {(t.employeesBelowOffQuota > 0 || t.employeesOverConsecutiveLimit > 0) && (
        <Callout
          tone="warn"
          className="mt-4"
          title="What the team is paying for client cover"
        >
          {t.employeesBelowOffQuota > 0 && (
            <p>
              {plural(t.employeesBelowOffQuota, "person")} did not receive their full weekly-off
              quota, because on every candidate day they were the only resource for a client process
              that was open.
            </p>
          )}
          {t.employeesOverConsecutiveLimit > 0 && (
            <p className={t.employeesBelowOffQuota > 0 ? "mt-1" : ""}>
              {plural(t.employeesOverConsecutiveLimit, "person")} worked a longer unbroken stretch
              than their configured limit. With one off day per week and near-daily client
              calendars, off days cannot always be spaced evenly without dropping cover.
            </p>
          )}
        </Callout>
      )}

      <Card className="mt-5" pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <CardHeader title="Per-person load" description="Sorted by the column you choose." className="mr-auto" />
          <Select
            value={podFilter}
            onChange={setPodFilter}
            className="w-[190px]"
            options={[
              { value: "all", label: "All pods" },
              ...(reference.data?.pods ?? []).map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <Select
            value={sort}
            onChange={(v) => setSort(v as SortKey)}
            className="w-[200px]"
            options={[
              { value: "workDays", label: "Sort by working days" },
              { value: "longestRun", label: "Sort by longest stretch" },
              { value: "weekendWorkDays", label: "Sort by weekend days" },
              { value: "assignmentCount", label: "Sort by assignments" },
              { value: "backfillDays", label: "Sort by backup cover given" },
              { value: "utilisationPct", label: "Sort by utilisation" },
              { value: "offDays", label: "Sort by off days" },
            ]}
          />
        </div>
        <div className="p-4">
          <Table>
            <thead>
              <tr>
                <Th>Employee</Th>
                <Th width={150}>Working days</Th>
                <Th align="right" width={70}>Off</Th>
                <Th align="right" width={70}>Leave</Th>
                <Th align="right" width={90}>Weekends</Th>
                <Th align="right" width={110}>Longest run</Th>
                <Th align="right" width={100}>Desks held</Th>
                <Th align="right" width={110}>Backup given</Th>
                <Th width={150}>Preferred off</Th>
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => {
                const pref = prefs.get(e.employeeId);
                return (
                  <Tr key={e.employeeId}>
                    <Td>
                      <span className="block font-medium text-ink">{e.name}</span>
                      <span className="nums block text-[11px] text-ink-4">{e.empCode}</span>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <span className="nums w-6 shrink-0 text-right text-ink">{e.workDays}</span>
                        <span className="min-w-[60px] flex-1">
                          <Meter
                            value={(e.workDays / maxWork) * 100}
                            tone={e.workDays > t.meanWorkDays + 2 ? "warn" : "accent"}
                          />
                        </span>
                      </div>
                    </Td>
                    <Td align="right">
                      {e.offDays}
                      {e.weeksBelowQuota > 0 && (
                        <Badge tone="warn" className="ml-1" title={`${plural(e.weeksBelowQuota, "week")} below their weekly-off quota`}>
                          -{e.weeksBelowQuota}
                        </Badge>
                      )}
                    </Td>
                    <Td align="right">{e.leaveDays || "-"}</Td>
                    <Td align="right">{e.weekendWorkDays}</Td>
                    <Td align="right">
                      {e.consecutiveBreached ? (
                        <Badge tone="warn" title="Longer than this person's configured limit">
                          {e.longestRun} d
                        </Badge>
                      ) : (
                        `${e.longestRun} d`
                      )}
                    </Td>
                    <Td align="right">{e.distinctBrandProcesses}</Td>
                    <Td align="right">
                      {e.backfillDays ? <Badge tone="info">{e.backfillDays}</Badge> : "-"}
                    </Td>
                    <Td className="text-[12px]">
                      <span className={clsx(e.preferredOffMissed > 0 && "text-warn")}>
                        {dayListLabel(pref?.preferredWeeklyOffs ?? "")}
                      </span>
                      <span className="block text-[11px] text-ink-4">
                        {e.preferredOffGranted} met, {e.preferredOffMissed} missed
                      </span>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Who gave backup cover"
            description="People who covered a client process outside their standing assignment. These are the flexible resources the operation leans on."
          />
          <div className="mt-3">
            {employees.filter((e) => e.backfillDays > 0).length === 0 ? (
              <EmptyState title="No backup cover was needed this month" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th align="right" width={110}>Days covering</Th>
                    <Th align="right" width={110}>Own workload</Th>
                  </tr>
                </thead>
                <tbody>
                  {employees
                    .filter((e) => e.backfillDays > 0)
                    .sort((a, b) => b.backfillDays - a.backfillDays)
                    .map((e) => (
                      <Tr key={e.employeeId}>
                        <Td className="text-ink">{e.name}</Td>
                        <Td align="right"><Badge tone="info">{e.backfillDays}</Badge></Td>
                        <Td align="right">{e.workDays} days</Td>
                      </Tr>
                    ))}
                </tbody>
              </Table>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Weekend distribution"
            description="Weekend work should be shared rather than always landing on the same people."
          />
          <div className="mt-3">
            <p className="mb-3 text-[12px] text-ink-3">
              Team average: {t.meanWeekendDays} weekend days each.
            </p>
            <Table>
              <thead>
                <tr>
                  <Th>Employee</Th>
                  <Th align="right" width={110}>Weekend days</Th>
                  <Th width={130}>vs average</Th>
                </tr>
              </thead>
              <tbody>
                {[...employees]
                  .sort((a, b) => b.weekendWorkDays - a.weekendWorkDays)
                  .slice(0, 10)
                  .map((e) => {
                    const delta = e.weekendWorkDays - t.meanWeekendDays;
                    return (
                      <Tr key={e.employeeId}>
                        <Td className="text-ink">{e.name}</Td>
                        <Td align="right">{e.weekendWorkDays}</Td>
                        <Td>
                          <span
                            className="nums text-[12px]"
                            style={{ color: delta > 1 ? "var(--color-warn)" : "var(--color-ink-3)" }}
                          >
                            {delta > 0 ? "+" : ""}
                            {delta.toFixed(1)}
                          </span>
                        </Td>
                      </Tr>
                    );
                  })}
              </tbody>
            </Table>
          </div>
        </Card>
      </div>
    </>
  );
}
