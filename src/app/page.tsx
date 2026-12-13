"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, Dot, EmptyState, KeyValue, LoadingBlock,
  Meter, PageHeader, StatTile, StatusBadge, Table, Td, Th, Tr,
} from "@/components/ui";
import { useFetch, useMonth } from "@/lib/hooks";
import { formatDate, monthLabel, pct, plural, relativeTime } from "@/lib/format";

interface Overview {
  month: string;
  monthLabel: string;
  organisation: {
    employeeCount: number; activeEmployees: number; podCount: number; brandCount: number;
    processCount: number; brandProcessCount: number; assignmentCount: number;
    singleResourceCount: number; singleResourcePct: number; unownedCount: number;
    unowned: { brandProcessId: string; label: string; tier: string }[];
    singlePointsOfFailure: { brandProcessId: string; label: string; tier: string }[];
  };
  people: { pendingLeaves: number; approvedLeavesThisMonth: number; availableCompOffs: number };
  holidays: { id: string; date: string; name: string; isOptional: boolean }[];
  rostered: boolean;
  roster: null | {
    id: string; name: string; status: string; version: number; versions: number;
    feasible: boolean; publishedAt: string | null;
    blockerCount: number; warningCount: number;
    coverage: {
      demandCells: number; satisfiedCells: number; gapCells: number; atRiskCells: number;
      coveragePct: number; brandProcessesWithGaps: number; singleResourceCount: number;
    };
    validation: null | { isValid: boolean; hardCount: number; softCount: number; infoCount: number; createdAt: string };
    fairness: {
      meanWorkDays: number; minWorkDays: number; maxWorkDays: number; giniWorkDays: number;
      preferenceSatisfactionPct: number; employeesOverConsecutiveLimit: number;
      employeesBelowOffQuota: number;
    };
    publishable: boolean;
  };
  recentActivity: { id: string; actor: string; action: string; entityType: string; summary: string; createdAt: string }[];
}

export default function OverviewPage() {
  const [month] = useMonth();
  const { data, loading, error } = useFetch<Overview>(`/overview?month=${month}`, [month]);

  const link = (href: string) => `${href}?month=${month}`;

  const readiness = useMemo(() => {
    if (!data) return null;
    const r = data.roster;
    if (!r) {
      return {
        tone: "neutral" as const,
        title: `No roster exists for ${monthLabel(month)} yet`,
        body: "Generate a draft to see coverage, conflicts and fairness for this month.",
        cta: { label: "Go to roster generator", href: link("/roster") },
      };
    }
    if (r.status === "PUBLISHED") {
      return {
        tone: "good" as const,
        title: `Version ${r.version} is published and in force`,
        body: `Validated with no hard violations and ${pct(r.coverage.coveragePct)} coverage of ${r.coverage.demandCells} client-days.`,
        cta: { label: "View roster", href: link("/roster") },
      };
    }
    if (r.validation && !r.validation.isValid) {
      return {
        tone: "bad" as const,
        title: `Draft v${r.version} cannot be published`,
        body: `An independent validation found ${plural(r.validation.hardCount, "hard constraint violation")}. These must be resolved first.`,
        cta: { label: "Open conflict centre", href: link("/conflicts") },
      };
    }
    return {
      tone: "accent" as const,
      title: `Draft v${r.version} is ready to publish`,
      body: `Passed independent validation with ${pct(r.coverage.coveragePct)} coverage and ${plural(r.validation?.softCount ?? 0, "preference trade-off")} recorded.`,
      cta: { label: "Review and publish", href: link("/approvals") },
    };
  }, [data, month, link]);

  if (loading && !data) return <LoadingBlock label="Loading overview" />;
  if (error) {
    return (
      <Callout tone="bad" title="Could not load the overview">
        {error.message}
      </Callout>
    );
  }
  if (!data || !readiness) return null;

  const org = data.organisation;
  const r = data.roster;

  return (
    <>
      <PageHeader
        title="Overview"
        description={`Operational picture for ${data.monthLabel}: how the organisation is set up, and whether this month can be staffed.`}
        actions={
          <Link href={link("/roster")}>
            <Button variant="primary">{data.roster ? "Open roster" : "Generate roster"}</Button>
          </Link>
        }
      />

      <Callout
        tone={readiness.tone}
        title={readiness.title}
        actions={
          <Link href={readiness.cta.href}>
            <Button size="sm">{readiness.cta.label}</Button>
          </Link>
        }
      >
        {readiness.body}
      </Callout>

      {/* Roster KPIs, only when there is a roster to describe. */}
      {r && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Client coverage"
            value={pct(r.coverage.coveragePct, r.coverage.coveragePct % 1 ? 1 : 0)}
            tone={r.coverage.gapCells === 0 ? "good" : "bad"}
            sub={
              r.coverage.gapCells === 0
                ? `All ${r.coverage.demandCells} required client-days are staffed`
                : `${plural(r.coverage.gapCells, "client-day")} with nobody rostered`
            }
          />
          <StatTile
            label="Must-fix conflicts"
            value={r.validation?.hardCount ?? "-"}
            tone={(r.validation?.hardCount ?? 0) === 0 ? "good" : "bad"}
            sub={
              (r.validation?.hardCount ?? 0) === 0
                ? "Independent validation found no hard violations"
                : "Publishing is blocked until these are resolved"
            }
          />
          <StatTile
            label="Preference trade-offs"
            value={r.validation?.softCount ?? "-"}
            tone={(r.validation?.softCount ?? 0) === 0 ? "good" : "warn"}
            sub="Soft constraints the engine had to bend for client cover"
          />
          <StatTile
            label="Backup cover used"
            value={r.coverage.atRiskCells}
            tone={r.coverage.atRiskCells === 0 ? "good" : "warn"}
            sub="Client-days held by someone outside their standing assignment"
          />
        </div>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Single points of failure"
            description="Brand processes that depend entirely on one person. This is a property of the assignment book, not of any particular roster."
            actions={
              <Link href={link("/assignments")}>
                <Button size="sm" variant="ghost">Manage assignments</Button>
              </Link>
            }
          />
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border p-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-ink-3">
                Sole-owner processes
              </p>
              <p className="nums mt-1 text-[22px] font-semibold leading-none text-ink">
                {org.singleResourceCount}
                <span className="ml-1.5 text-[13px] font-normal text-ink-3">
                  of {org.brandProcessCount}
                </span>
              </p>
              <div className="mt-2">
                <Meter value={org.singleResourcePct} tone="warn" />
              </div>
              <p className="mt-1.5 text-[12px] text-ink-3">
                {pct(org.singleResourcePct, 1)} of client processes
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-ink-3">
                Enterprise at risk
              </p>
              <p className="nums mt-1 text-[22px] font-semibold leading-none text-ink">
                {org.singlePointsOfFailure.length}
              </p>
              <p className="mt-2 text-[12px] leading-snug text-ink-3">
                Enterprise-tier processes with a single owner. These carry the most revenue risk.
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-ink-3">
                Unowned processes
              </p>
              <p
                className="nums mt-1 text-[22px] font-semibold leading-none"
                style={{ color: org.unownedCount ? "var(--color-bad)" : "var(--color-good)" }}
              >
                {org.unownedCount}
              </p>
              <p className="mt-2 text-[12px] leading-snug text-ink-3">
                {org.unownedCount
                  ? "Nobody is assigned. No roster can cover these."
                  : "Every active client process has at least one owner."}
              </p>
            </div>
          </div>

          {org.singlePointsOfFailure.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-[12px] font-medium text-ink-2">
                Enterprise processes with one owner
              </p>
              <div className="flex flex-wrap gap-1.5">
                {org.singlePointsOfFailure.map((s) => (
                  <Badge key={s.brandProcessId} tone="warn">
                    <Dot tone="warn" />
                    {s.label}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {org.unowned.length > 0 && (
            <div className="mt-4">
              <Callout tone="bad" title="These client processes have nobody assigned">
                <ul className="mt-1 list-inside list-disc">
                  {org.unowned.map((u) => (
                    <li key={u.brandProcessId}>{u.label}</li>
                  ))}
                </ul>
              </Callout>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Organisation" description="The shape of the operation." />
          <div className="mt-4">
            <KeyValue
              items={[
                { label: "Employees", value: `${org.activeEmployees} active of ${org.employeeCount}` },
                { label: "Pods", value: org.podCount },
                { label: "Brands", value: org.brandCount },
                { label: "Processes", value: org.processCount },
                { label: "Client processes", value: org.brandProcessCount },
                { label: "Assignments", value: org.assignmentCount },
              ]}
            />
          </div>
          <div className="mt-4 border-t pt-4">
            <KeyValue
              items={[
                {
                  label: "Pending leave",
                  value: (
                    <Link href={link("/calendar")} className="text-accent hover:underline">
                      {plural(data.people.pendingLeaves, "request")} awaiting a decision
                    </Link>
                  ),
                },
                {
                  label: "Approved leave this month",
                  value: plural(data.people.approvedLeavesThisMonth, "request"),
                },
                { label: "Comp-offs available", value: data.people.availableCompOffs },
                { label: "Public holidays", value: plural(data.holidays.length, "day") },
              ]}
            />
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {r && (
          <Card className="lg:col-span-2">
            <CardHeader
              title="How the month treats the team"
              description="Fairness is a soft goal: client coverage always wins, and whatever it costs the team is recorded here rather than hidden."
              actions={
                <Link href={link("/analytics")}>
                  <Button size="sm" variant="ghost">Full analytics</Button>
                </Link>
              }
            />
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MiniStat
                label="Working days"
                value={`${r.fairness.minWorkDays}-${r.fairness.maxWorkDays}`}
                sub={`Mean ${r.fairness.meanWorkDays}`}
              />
              <MiniStat
                label="Load evenness"
                value={r.fairness.giniWorkDays.toFixed(3)}
                sub="Gini, 0 is perfectly even"
                tone={r.fairness.giniWorkDays <= 0.1 ? "good" : "warn"}
              />
              <MiniStat
                label="Preferred offs met"
                value={pct(r.fairness.preferenceSatisfactionPct, 1)}
                sub="Of requested weekly-off days"
                tone={r.fairness.preferenceSatisfactionPct >= 60 ? "good" : "warn"}
              />
              <MiniStat
                label="Over run limit"
                value={r.fairness.employeesOverConsecutiveLimit}
                sub="People working longer stretches than their limit"
                tone={r.fairness.employeesOverConsecutiveLimit === 0 ? "good" : "warn"}
              />
            </div>
            {r.warningCount > 0 && (
              <div className="mt-4">
                <Callout tone="warn" title={`${plural(r.warningCount, "structural warning")} on this month`}>
                  The engine could satisfy every client requirement, but only by deviating from
                  something - typically covering a sole owner&rsquo;s weekly off with a trained
                  backup. The conflict centre lists each one and what would remove it.
                </Callout>
              </div>
            )}
          </Card>
        )}

        <Card className={r ? "" : "lg:col-span-3"}>
          <CardHeader title="Recent activity" description="Every change is recorded." actions={
            <Link href={link("/audit")}>
              <Button size="sm" variant="ghost">All history</Button>
            </Link>
          } />
          <div className="mt-3">
            {data.recentActivity.length === 0 ? (
              <EmptyState title="Nothing recorded yet" />
            ) : (
              <ul className="divide-y">
                {data.recentActivity.map((a) => (
                  <li key={a.id} className="py-2.5">
                    <p className="text-[12px] leading-snug text-ink-2">{a.summary}</p>
                    <p className="mt-1 text-[11px] text-ink-4">
                      {a.actor} &middot; {relativeTime(a.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      {data.holidays.length > 0 && (
        <Card className="mt-4">
          <CardHeader
            title={`Public holidays in ${data.monthLabel}`}
            description="A holiday closes a brand's calendar only if that calendar observes holidays. An employee gets the day off only when every process they serve is closed."
            actions={
              <Link href={link("/calendar")}>
                <Button size="sm" variant="ghost">Manage</Button>
              </Link>
            }
          />
          <div className="mt-3">
            <Table>
              <thead>
                <tr>
                  <Th width={110}>Date</Th>
                  <Th>Holiday</Th>
                  <Th width={160}>Observance</Th>
                </tr>
              </thead>
              <tbody>
                {data.holidays.map((h) => (
                  <Tr key={h.id}>
                    <Td className="nums">{formatDate(h.date)}</Td>
                    <Td className="text-ink">{h.name}</Td>
                    <Td>
                      {h.isOptional ? (
                        <Badge tone="neutral">Optional - calendars stay open</Badge>
                      ) : (
                        <StatusBadge status="ACTIVE" />
                      )}
                    </Td>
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

function MiniStat({
  label, value, sub, tone = "neutral",
}: {
  label: string; value: React.ReactNode; sub?: string; tone?: "neutral" | "good" | "warn" | "bad";
}) {
  const colour = {
    neutral: "var(--color-ink)", good: "var(--color-good)",
    warn: "var(--color-warn)", bad: "var(--color-bad)",
  }[tone];
  return (
    <div className="rounded-md border p-3">
      <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-ink-3">{label}</p>
      <p className="nums mt-1 text-[19px] font-semibold leading-none" style={{ color: colour }}>
        {value}
      </p>
      {sub && <p className="mt-1.5 text-[11px] leading-snug text-ink-3">{sub}</p>}
    </div>
  );
}
