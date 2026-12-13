"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, Dot, EmptyState, LoadingBlock,
  PageHeader, Select, SeverityBadge, StatTile, Tabs, toast,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useAction, useFetch, useMonth, useParam } from "@/lib/hooks";
import { formatDateLong, monthLabel, plural } from "@/lib/format";
import type { Infeasibility, Reference, RosterListItem, ValidationIssue, ValidationSummary } from "@/lib/types";

/**
 * The Conflict Centre.
 *
 * Everything the validator found, in the order it matters: what blocks
 * publishing, then what the team pays for client cover, then what is merely
 * worth knowing. Each finding carries a plain-English explanation and the
 * action that would clear it, because "H06" tells an ops manager nothing.
 */

interface ConflictsPayload {
  rosterId: string;
  month: string;
  rosterStatus: string;
  feasible: boolean;
  blockers: Infeasibility[];
  warnings: Infeasibility[];
  catalogue: { code: string; severity: string; label: string; rationale: string }[];
  validationRun: null | {
    id: string; isValid: boolean; hardCount: number; softCount: number; infoCount: number;
    summary: ValidationSummary; triggeredBy: string; createdAt: string;
  };
  issues: ValidationIssue[];
  total: number;
  message?: string;
}

export default function ConflictsPage() {
  const [month] = useMonth();
  const [rosterId, setRosterId] = useParam("roster");
  const [severity, setSeverity] = useState("HARD");
  const [code, setCode] = useState("all");
  const [podFilter, setPodFilter] = useState("all");

  const reference = useFetch<Reference>("/reference");
  const list = useFetch<{ items: RosterListItem[] }>(`/rosters?month=${month}`, [month]);
  const activeId = useMemo(() => {
    if (rosterId) return rosterId;
    const items = list.data?.items ?? [];
    return items.find((r) => r.status === "PUBLISHED")?.id ?? items[0]?.id ?? null;
  }, [rosterId, list.data]);

  const conflicts = useFetch<ConflictsPayload>(
    activeId ? `/rosters/${activeId}/conflicts` : null,
    [activeId],
  );
  const { busy, run } = useAction();

  const revalidate = () =>
    run(() => api.post<{ isValid: boolean; hardCount: number }>(`/rosters/${activeId}/validate`), {
      onSuccess: async (r) => {
        await conflicts.reload();
        toast(
          r.isValid ? "Re-validated: no hard violations." : `Re-validated: ${plural(r.hardCount, "hard violation")}.`,
          r.isValid ? "good" : "bad",
        );
      },
      onError: (e) => toast(e.message, "bad"),
    });

  const podOf = useMemo(
    () => new Map((reference.data?.employees ?? []).map((e) => [e.id, e.podId])),
    [reference.data],
  );
  const brandPod = useMemo(
    () => new Map((reference.data?.brandProcesses ?? []).map((bp) => [bp.id, bp.brand.podId])),
    [reference.data],
  );

  const issues = useMemo(() => {
    const all = conflicts.data?.issues ?? [];
    return all
      .filter((i) => severity === "all" || i.severity === severity)
      .filter((i) => code === "all" || i.code === code)
      .filter((i) => {
        if (podFilter === "all") return true;
        const pod = (i.employeeId && podOf.get(i.employeeId)) || (i.brandProcessId && brandPod.get(i.brandProcessId));
        return pod === podFilter;
      });
  }, [conflicts.data, severity, code, podFilter, podOf, brandPod]);

  const codesInSeverity = useMemo(() => {
    const all = conflicts.data?.issues ?? [];
    const counts = new Map<string, number>();
    for (const i of all) {
      if (severity !== "all" && i.severity !== severity) continue;
      counts.set(i.code, (counts.get(i.code) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [conflicts.data, severity]);

  if (list.loading) return <LoadingBlock label="Loading" />;
  if (!activeId) {
    return (
      <>
        <PageHeader title="Conflict centre" />
        <Card>
          <EmptyState
            title={`No roster exists for ${monthLabel(month)}`}
            description="Conflicts are found by validating a generated roster."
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
  if (conflicts.loading && !conflicts.data) return <LoadingBlock label="Loading findings" />;
  const c = conflicts.data;
  if (!c) return <Callout tone="bad" title="Could not load findings" />;
  const run_ = c.validationRun;

  return (
    <>
      <PageHeader
        title="Conflict centre"
        description="Findings from an independent validation of the saved roster. Hard violations block publishing; soft findings are the price the team paid for client cover."
        actions={
          <>
            {(list.data?.items.length ?? 0) > 1 && (
              <Select
                value={activeId}
                onChange={setRosterId}
                className="w-[210px]"
                options={(list.data?.items ?? []).map((r) => ({
                  value: r.id,
                  label: `v${r.version} - ${r.status.toLowerCase()}`,
                }))}
              />
            )}
            <Button onClick={revalidate} busy={busy}>Re-validate now</Button>
            <Link href={`/roster?month=${month}&roster=${activeId}`}>
              <Button variant="ghost">Open roster</Button>
            </Link>
          </>
        }
      />

      {run_ && (
        <>
          <Callout
            tone={run_.isValid ? "good" : "bad"}
            title={
              run_.isValid
                ? "This roster passes independent validation"
                : `${plural(run_.hardCount, "hard constraint violation")} must be resolved before publishing`
            }
          >
            {run_.isValid
              ? `Every hard constraint holds: ${run_.summary.coveragePct}% of ${run_.summary.demandCells} required client-days are staffed, nobody is double-booked, and no one is rostered while unavailable.`
              : "The engine and the validator are independent. These findings come from re-reading the saved roster against the source data, not from the generator's own report."}
          </Callout>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Must fix" value={run_.hardCount} tone={run_.hardCount ? "bad" : "good"}
              sub="Hard constraints - publishing is blocked" onClick={() => { setSeverity("HARD"); setCode("all"); }} />
            <StatTile label="Trade-offs" value={run_.softCount} tone={run_.softCount ? "warn" : "good"}
              sub="Preferences bent to protect client cover" onClick={() => { setSeverity("SOFT"); setCode("all"); }} />
            <StatTile label="For information" value={run_.infoCount} tone="info"
              sub="Risks and deviations worth knowing" onClick={() => { setSeverity("INFO"); setCode("all"); }} />
            <StatTile label="Structural warnings" value={c.warnings.length} tone={c.warnings.length ? "warn" : "good"}
              sub="Requirements only satisfiable by deviating from something" />
          </div>
        </>
      )}

      {c.blockers.length > 0 && (
        <Card className="mt-5">
          <CardHeader
            title="Why this month cannot be fully staffed"
            description="These are structural: no arrangement of the current team satisfies them. Each one lists what would remove it."
          />
          <ul className="mt-3 space-y-2.5">
            {c.blockers.map((b, i) => (
              <FindingCard key={i} finding={b} />
            ))}
          </ul>
        </Card>
      )}

      <Card className="mt-5" pad={false}>
        <div className="px-4 pt-3">
          <Tabs
            active={severity}
            onChange={(k) => { setSeverity(k); setCode("all"); }}
            tabs={[
              { key: "HARD", label: "Must fix", count: run_?.hardCount ?? 0 },
              { key: "SOFT", label: "Trade-offs", count: run_?.softCount ?? 0 },
              { key: "INFO", label: "For information", count: run_?.infoCount ?? 0 },
              { key: "all", label: "Everything", count: c.total },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Select
            value={code}
            onChange={setCode}
            className="w-[290px]"
            options={[
              { value: "all", label: `All types (${codesInSeverity.reduce((s, [, n]) => s + n, 0)})` },
              ...codesInSeverity.map(([k, n]) => ({
                value: k,
                label: `${c.catalogue.find((x) => x.code === k)?.label ?? k} (${n})`,
              })),
            ]}
          />
          <Select
            value={podFilter}
            onChange={setPodFilter}
            className="w-[190px]"
            options={[
              { value: "all", label: "All pods" },
              ...(reference.data?.pods ?? []).map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <span className="ml-auto text-[12px] text-ink-3">
            {plural(issues.length, "finding")}
          </span>
        </div>

        <div className="p-4">
          {issues.length === 0 ? (
            <EmptyState
              title={severity === "HARD" ? "No hard violations" : "Nothing matches these filters"}
              description={
                severity === "HARD"
                  ? "Every mandatory constraint holds. This roster can be published."
                  : undefined
              }
            />
          ) : (
            <ul className="space-y-2.5">
              {issues.slice(0, 200).map((i, n) => (
                <IssueCard key={i.id ?? n} issue={i} catalogue={c.catalogue} month={month} rosterId={activeId} />
              ))}
              {issues.length > 200 && (
                <li className="pt-2 text-center text-[12px] text-ink-3">
                  Showing the first 200 of {issues.length}. Narrow the filters to see the rest.
                </li>
              )}
            </ul>
          )}
        </div>
      </Card>

      {c.warnings.length > 0 && (
        <Card className="mt-5">
          <CardHeader
            title="Structural warnings"
            description="Satisfiable, but only by deviating from something - usually covering a sole owner's weekly off with a trained backup."
          />
          <ul className="mt-3 space-y-2.5">
            {c.warnings.map((w, i) => (
              <FindingCard key={i} finding={w} />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function FindingCard({ finding }: { finding: Infeasibility }) {
  return (
    <li className="rounded-md border p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={finding.severity} />
        <span className="text-[13px] font-medium text-ink">{finding.title}</span>
        <Badge tone="neutral" title="Diagnostic code">{finding.code}</Badge>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-ink-2">{finding.explanation}</p>
      {finding.suggestions.length > 0 && (
        <>
          <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-3">
            What would fix it
          </p>
          <ul className="mt-1 space-y-1">
            {finding.suggestions.map((s, i) => (
              <li key={i} className="flex gap-1.5 text-[12px] leading-relaxed text-ink-2">
                <span className="mt-1.5"><Dot tone="accent" /></span>
                <span>{s}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

function IssueCard({
  issue,
  catalogue,
  month,
  rosterId,
}: {
  issue: ValidationIssue;
  catalogue: { code: string; label: string; rationale: string }[];
  month: string;
  rosterId: string;
}) {
  const meta = catalogue.find((c) => c.code === issue.code);
  return (
    <li className="rounded-md border p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={issue.severity} />
        <span className="text-[13px] font-medium text-ink">{issue.title}</span>
        <Badge tone="neutral" title={meta?.rationale ?? issue.code}>
          {meta?.label ?? issue.code}
        </Badge>
        {issue.date && (
          <span className="nums text-[11px] text-ink-4">{formatDateLong(issue.date)}</span>
        )}
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-ink-2">{issue.explanation}</p>
      {issue.recommendation && (
        <p className="mt-2 rounded-sm bg-canvas px-2.5 py-1.5 text-[12px] leading-relaxed text-ink-2">
          <span className="font-medium">Suggested action: </span>
          {issue.recommendation}
        </p>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {issue.employee && (
          <Link
            href={`/employees?month=${month}&employee=${issue.employee.id}`}
            className="text-[12px] text-accent hover:underline"
          >
            {issue.employee.name}
          </Link>
        )}
        {issue.brandProcess && (
          <Link
            href={`/brands?month=${month}&brand=${issue.brandProcess.brand.id}`}
            className="text-[12px] text-accent hover:underline"
          >
            {issue.brandProcess.brand.name} / {issue.brandProcess.process.name}
          </Link>
        )}
        {issue.employeeId && issue.date && (
          <Link
            href={`/roster?month=${month}&roster=${rosterId}`}
            className="text-[12px] text-ink-3 hover:text-accent hover:underline"
          >
            Open in roster
          </Link>
        )}
      </div>
    </li>
  );
}
