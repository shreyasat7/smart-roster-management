"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, EmptyState, Field, LoadingBlock, Modal,
  PageHeader, SeverityBadge, StatTile, StatusBadge, Table, Td, Textarea, Th, Tr, toast,
} from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAction, useFetch, useMonth, useParam } from "@/lib/hooks";
import { monthLabel, pct, plural, relativeTime } from "@/lib/format";
import type { RosterDetail, RosterListItem } from "@/lib/types";

/**
 * Approval, publishing, versions and rollback.
 *
 * Publishing is the one action with consequences outside this tool - people
 * arrange their lives around a published roster - so it is gated on a fresh,
 * independent validation of the saved rows, and a refusal explains exactly
 * what is in the way rather than greying out a button.
 */

interface CompareOutcome {
  key: string; name: string; description: string; feasible: boolean;
  coveragePct: number; gapCells: number; atRiskCells: number;
  hardViolations: number; softViolations: number; fairnessSpread: number;
  giniWorkDays: number; preferenceSatisfactionPct: number;
  backfillAssignments: number; offDaysMoved: number; employeesOverRunLimit: number;
  overall: number | null; rank?: number;
}

export default function ApprovalsPage() {
  const [month] = useMonth();
  const [rosterId, setRosterId] = useParam("roster");
  const list = useFetch<{ items: RosterListItem[] }>(`/rosters?month=${month}`, [month]);
  const activeId = useMemo(() => {
    if (rosterId) return rosterId;
    const items = list.data?.items ?? [];
    return items.find((r) => r.status === "PUBLISHED")?.id ?? items[0]?.id ?? null;
  }, [rosterId, list.data]);

  const detail = useFetch<RosterDetail>(activeId ? `/rosters/${activeId}` : null, [activeId]);
  const [publishing, setPublishing] = useState(false);
  const [comparison, setComparison] = useState<{ outcomes: CompareOutcome[]; recommendedKey: string; rationale: string } | null>(null);
  const { busy, run } = useAction();

  const compare = () =>
    run(() => api.post<{ outcomes: CompareOutcome[]; recommendedKey: string; rationale: string }>("/compare", { month }), {
      onSuccess: (r) => { setComparison(r); toast("Compared four scheduling strategies.", "good"); },
      onError: (e) => toast(e.message, "bad"),
    });

  const rollback = (id: string, version: number) =>
    run(() => api.post(`/rosters/${id}/rollback`), {
      onSuccess: async () => {
        await Promise.all([list.reload(), detail.reload()]);
        setRosterId(id);
        toast(`Version ${version} is current again.`, "good");
      },
      onError: (e) => toast(e.message, "bad"),
    });

  if (list.loading) return <LoadingBlock label="Loading versions" />;
  const rosters = list.data?.items ?? [];

  if (rosters.length === 0) {
    return (
      <>
        <PageHeader title="Approve & publish" />
        <Card>
          <EmptyState
            title={`No roster exists for ${monthLabel(month)}`}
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

  const d = detail.data;
  const published = rosters.find((r) => r.status === "PUBLISHED");

  return (
    <>
      <PageHeader
        title="Approve & publish"
        description={`Version history for ${monthLabel(month)}. A roster is only published after an independent validation of the saved roster passes - the generator's own verdict is never the deciding vote.`}
        actions={<Button onClick={compare} busy={busy}>Compare strategies</Button>}
      />

      {d && (
        <>
          <Callout
            tone={d.validation?.isValid ? (d.status === "PUBLISHED" ? "good" : "accent") : "bad"}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {d.name} &middot; v{d.version}
                <StatusBadge status={d.status} />
                {d.parent && <Badge tone="neutral">revision of v{d.parent.version}</Badge>}
              </span>
            }
            actions={
              <>
                {d.status === "DRAFT" && (
                  <Button variant="primary" onClick={() => setPublishing(true)} disabled={!d.validation}>
                    Publish this version
                  </Button>
                )}
                {d.status === "ARCHIVED" && (
                  <Button onClick={() => void rollback(d.id, d.version)} busy={busy}>
                    Make this version current
                  </Button>
                )}
                <Link href={`/roster?month=${month}&roster=${d.id}`}>
                  <Button variant="ghost">Open roster</Button>
                </Link>
                <Link href={`/conflicts?month=${month}&roster=${d.id}`}>
                  <Button variant="ghost">Review findings</Button>
                </Link>
              </>
            }
          >
            {!d.validation ? (
              "This version has not been validated yet."
            ) : d.validation.isValid ? (
              <>
                Independently validated {relativeTime(d.validation.createdAt)}: no hard violations,{" "}
                {pct(d.validation.summary.coveragePct)} coverage of{" "}
                {d.validation.summary.demandCells} required client-days.
                {d.status === "PUBLISHED" && d.publishedAt && (
                  <> Published {relativeTime(d.publishedAt)} by {d.publishedBy}.</>
                )}
              </>
            ) : (
              <>
                {plural(d.validation.hardCount, "hard constraint violation")} found.{" "}
                <strong>Publishing is blocked</strong> until they are resolved.
              </>
            )}
          </Callout>

          {d.validation && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="Coverage" value={pct(d.validation.summary.coveragePct, d.validation.summary.coveragePct % 1 ? 1 : 0)}
                tone={d.validation.summary.coveragePct === 100 ? "good" : "bad"}
                sub={`${d.validation.summary.satisfiedCells} of ${d.validation.summary.demandCells} client-days`} />
              <StatTile label="Must fix" value={d.validation.hardCount} tone={d.validation.hardCount ? "bad" : "good"} sub="Blocks publishing" />
              <StatTile label="Trade-offs" value={d.validation.softCount} tone={d.validation.softCount ? "warn" : "good"} sub="Accepted to protect client cover" />
              <StatTile label="Manual edits" value={d.days.filter((x) => x.isManualOverride).length} tone="info" sub="Kept through regeneration" />
            </div>
          )}
        </>
      )}

      <Card className="mt-5">
        <CardHeader
          title="Version history"
          description="Every generation and revision is kept. Publishing a version archives the previous one rather than deleting it, so you can always go back."
        />
        <div className="mt-3">
          <Table>
            <thead>
              <tr>
                <Th width={70}>Version</Th>
                <Th width={110}>Status</Th>
                <Th align="right" width={90}>Coverage</Th>
                <Th align="right" width={80}>Must fix</Th>
                <Th align="right" width={90}>Trade-offs</Th>
                <Th width={150}>Created</Th>
                <Th>Notes</Th>
                <Th width={180} />
              </tr>
            </thead>
            <tbody>
              {rosters.map((r) => (
                <Tr key={r.id} selected={r.id === activeId} onClick={() => setRosterId(r.id)}>
                  <Td className="nums font-medium text-ink">
                    v{r.version}
                    {r.parentRosterId && <span className="ml-1 text-[11px] text-ink-4">rev</span>}
                  </Td>
                  <Td><StatusBadge status={r.status} /></Td>
                  <Td align="right">
                    {r.latestValidation ? pct(r.latestValidation.summary.coveragePct, r.latestValidation.summary.coveragePct % 1 ? 1 : 0) : "-"}
                  </Td>
                  <Td align="right">
                    {r.latestValidation
                      ? r.latestValidation.hardCount === 0
                        ? <Badge tone="good">0</Badge>
                        : <Badge tone="bad">{r.latestValidation.hardCount}</Badge>
                      : "-"}
                  </Td>
                  <Td align="right">{r.latestValidation?.softCount ?? "-"}</Td>
                  <Td className="text-[12px]">{relativeTime(r.createdAt)} by {r.createdBy}</Td>
                  <Td className="text-[12px] text-ink-3">
                    {r.notes ?? (r.blockerCount ? `${plural(r.blockerCount, "blocker")}` : "")}
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1.5">
                      {r.status === "ARCHIVED" && (
                        <Button size="sm" onClick={() => void rollback(r.id, r.version)} busy={busy}>
                          Make current
                        </Button>
                      )}
                      {r.status === "DRAFT" && r.id === activeId && (
                        <Button size="sm" variant="primary" onClick={() => setPublishing(true)}>
                          Publish
                        </Button>
                      )}
                      <a href={`/api/rosters/${r.id}/export?layout=grid`} download onClick={(e) => e.stopPropagation()}>
                        <Button size="sm" variant="ghost">CSV</Button>
                      </a>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
        {published && (
          <p className="mt-3 text-[12px] leading-relaxed text-ink-3">
            Version {published.version} is currently in force. Rolling back to an older version
            re-validates it first: data moves on, and a roster that was valid when it was built can
            be invalid today.
          </p>
        )}
      </Card>

      {comparison && (
        <Card className="mt-5">
          <CardHeader
            title="Alternative scheduling strategies"
            description="Each option is generated by the real engine and checked by the real validator, so every row is a roster you could actually publish - except where it says otherwise."
          />
          <Callout tone="accent" className="mt-3">{comparison.rationale}</Callout>
          <div className="mt-3">
            <Table>
              <thead>
                <tr>
                  <Th width={40}>#</Th>
                  <Th>Strategy</Th>
                  <Th align="right" width={90}>Coverage</Th>
                  <Th align="right" width={90}>Uncovered</Th>
                  <Th align="right" width={90}>Must fix</Th>
                  <Th align="right" width={95}>Trade-offs</Th>
                  <Th align="right" width={95}>Preferred offs</Th>
                  <Th align="right" width={95}>Load spread</Th>
                  <Th align="right" width={90}>Score</Th>
                </tr>
              </thead>
              <tbody>
                {[...comparison.outcomes].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).map((o) => (
                  <Tr key={o.key}>
                    <Td className="nums">{o.rank}</Td>
                    <Td>
                      <span className="block font-medium text-ink">
                        {o.name}
                        {o.key === comparison.recommendedKey && <Badge tone="good" className="ml-1.5">Recommended</Badge>}
                      </span>
                      <span className="block text-[12px] leading-snug text-ink-3">{o.description}</span>
                    </Td>
                    <Td align="right">{pct(o.coveragePct, o.coveragePct % 1 ? 1 : 0)}</Td>
                    <Td align="right">{o.gapCells ? <Badge tone="bad">{o.gapCells}</Badge> : "0"}</Td>
                    <Td align="right">{o.hardViolations ? <Badge tone="bad">{o.hardViolations}</Badge> : "0"}</Td>
                    <Td align="right">{o.softViolations}</Td>
                    <Td align="right">{pct(o.preferenceSatisfactionPct, 1)}</Td>
                    <Td align="right">{o.fairnessSpread} d</Td>
                    <Td align="right">
                      {o.overall === null ? (
                        <Badge tone="bad" title="This roster has gaps or hard violations, so it cannot be published">
                          Not publishable
                        </Badge>
                      ) : (
                        o.overall.toFixed(1)
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-ink-3">
            The score weighs coverage, soft-constraint quality, preference satisfaction and how much
            backup cover is needed. It is deliberately withheld from any strategy that cannot be
            published: a plan that refuses to stretch anybody scores well on every people metric
            precisely because it leaves clients uncovered.
          </p>
        </Card>
      )}

      {publishing && d && (
        <PublishModal
          detail={d}
          onClose={() => setPublishing(false)}
          onPublished={async () => {
            setPublishing(false);
            await Promise.all([list.reload(), detail.reload()]);
          }}
        />
      )}
    </>
  );
}

function PublishModal({
  detail,
  onClose,
  onPublished,
}: {
  detail: RosterDetail;
  onClose: () => void;
  onPublished: () => Promise<void>;
}) {
  const [notes, setNotes] = useState("");
  const [refusal, setRefusal] = useState<{ message: string; hardCount?: number; blockingIssues?: { code: string; title: string; explanation: string; recommendation: string | null }[] } | null>(null);
  const { busy, run } = useAction();

  const publish = () =>
    run(() => api.post(`/rosters/${detail.id}/publish`, { notes: notes.trim() || null }), {
      onSuccess: async () => {
        toast(`Version ${detail.version} is published.`, "good");
        await onPublished();
      },
      onError: (e: ApiError) => {
        const details = e.details as { hardCount?: number; blockingIssues?: never[] } | undefined;
        setRefusal({ message: e.message, hardCount: details?.hardCount, blockingIssues: details?.blockingIssues });
      },
    });

  return (
    <Modal
      open
      onClose={onClose}
      width={600}
      title={`Publish ${detail.name} v${detail.version}?`}
      description="Publishing re-validates the saved roster from scratch. If anything has changed since it was generated, publishing is refused and you will see why."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={publish} busy={busy}>Validate and publish</Button>
        </>
      }
    >
      <div className="grid gap-3.5">
        <Callout tone="neutral">
          <ul className="space-y-1">
            <li>{plural(detail.days.length, "employee-day")} will become the roster in force.</li>
            <li>
              {detail.days.filter((d) => d.isManualOverride).length > 0
                ? `${plural(detail.days.filter((d) => d.isManualOverride).length, "manual edit")} are included.`
                : "No manual edits are included."}
            </li>
            <li>Any previously published version for this month will be archived, not deleted.</li>
          </ul>
        </Callout>

        <Field label="Publishing note" hint="Recorded in the change history.">
          <Textarea value={notes} onChange={setNotes} rows={2} placeholder="e.g. Signed off with the pod leads on Friday" />
        </Field>

        {refusal && (
          <Callout tone="bad" title="Publishing was refused">
            <p>{refusal.message}</p>
            {refusal.blockingIssues && refusal.blockingIssues.length > 0 && (
              <ul className="mt-2 space-y-2">
                {refusal.blockingIssues.slice(0, 5).map((b, i) => (
                  <li key={i}>
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity="HARD" />
                      <span className="font-medium">{b.title}</span>
                    </div>
                    {b.recommendation && <p className="mt-0.5 text-[12px] opacity-85">{b.recommendation}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Callout>
        )}
      </div>
    </Modal>
  );
}
