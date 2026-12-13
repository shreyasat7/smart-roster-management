"use client";

import { useMemo, useState } from "react";
import {
  Badge, Card, EmptyState, Input, LoadingBlock, PageHeader, Select, Table, Td, Th, Tr,
} from "@/components/ui";
import { useFetch } from "@/lib/hooks";
import { plural, relativeTime } from "@/lib/format";

/**
 * Change history.
 *
 * Automation that a manager cannot audit is automation they cannot trust, so
 * every write - generation, edit, publish, rollback, approval, configuration
 * change - is recorded with who did it and what changed.
 */

interface AuditRow {
  id: string; action: string; entityType: string; entityId: string;
  summary: string; actor: string; createdAt: string;
  before: string | null; after: string | null;
}

const ACTION_TONE: Record<string, "good" | "warn" | "bad" | "info" | "accent" | "neutral"> = {
  CREATE: "good", UPDATE: "info", DELETE: "bad",
  GENERATE: "accent", PUBLISH: "good", ROLLBACK: "warn",
  MANUAL_EDIT: "warn", REGENERATE: "accent", VALIDATE: "neutral",
  APPROVE: "good", REJECT: "bad", SIMULATE: "neutral", CONFIG: "info",
};

export default function AuditPage() {
  const [action, setAction] = useState("all");
  const [entity, setEntity] = useState("all");
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const list = useFetch<{ items: AuditRow[]; total: number }>("/audit?limit=300");

  const { rows, actions, entities } = useMemo(() => {
    const all = list.data?.items ?? [];
    const needle = q.trim().toLowerCase();
    return {
      rows: all.filter(
        (a) =>
          (action === "all" || a.action === action) &&
          (entity === "all" || a.entityType === entity) &&
          (!needle ||
            a.summary.toLowerCase().includes(needle) ||
            a.actor.toLowerCase().includes(needle)),
      ),
      actions: [...new Set(all.map((a) => a.action))].sort(),
      entities: [...new Set(all.map((a) => a.entityType))].sort(),
    };
  }, [list.data, action, entity, q]);

  if (list.loading) return <LoadingBlock label="Loading change history" />;

  return (
    <>
      <PageHeader
        title="Change history"
        description="Every write the system has made, and who made it. Automation that cannot be audited cannot be trusted, so nothing here is hidden - including the engine's own actions."
      />

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Input value={q} onChange={setQ} placeholder="Search description or actor" className="w-[250px]" />
          <Select
            value={action}
            onChange={setAction}
            className="w-[180px]"
            options={[
              { value: "all", label: "Any action" },
              ...actions.map((a) => ({ value: a, label: a.toLowerCase().replace(/_/g, " ") })),
            ]}
          />
          <Select
            value={entity}
            onChange={setEntity}
            className="w-[180px]"
            options={[
              { value: "all", label: "Anything" },
              ...entities.map((e) => ({ value: e, label: e })),
            ]}
          />
          <span className="ml-auto text-[12px] text-ink-3">
            {plural(rows.length, "entry")}
            {rows.length !== (list.data?.total ?? 0) && ` of ${list.data?.total}`}
          </span>
        </div>
        <div className="p-4">
          {rows.length === 0 ? (
            <EmptyState title="Nothing matches these filters" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={140}>When</Th>
                  <Th width={140}>Action</Th>
                  <Th width={150}>Record</Th>
                  <Th>What changed</Th>
                  <Th width={140}>By</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const hasDiff = Boolean(a.before || a.after);
                  return (
                    <Tr
                      key={a.id}
                      onClick={hasDiff ? () => setExpanded(expanded === a.id ? null : a.id) : undefined}
                      selected={expanded === a.id}
                    >
                      <Td className="text-[12px]" title={a.createdAt}>{relativeTime(a.createdAt)}</Td>
                      <Td>
                        <Badge tone={ACTION_TONE[a.action] ?? "neutral"}>
                          {a.action.toLowerCase().replace(/_/g, " ")}
                        </Badge>
                      </Td>
                      <Td className="text-[12px] text-ink-3">{a.entityType}</Td>
                      <Td className="text-ink-2">
                        {a.summary}
                        {expanded === a.id && hasDiff && (
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            {a.before && (
                              <pre className="overflow-x-auto rounded-md border bg-surface-2 p-2.5 text-[11px] leading-relaxed text-ink-3">
                                <span className="mb-1 block font-sans font-medium text-ink-4">Before</span>
                                {pretty(a.before)}
                              </pre>
                            )}
                            {a.after && (
                              <pre className="overflow-x-auto rounded-md border bg-surface-2 p-2.5 text-[11px] leading-relaxed text-ink-3">
                                <span className="mb-1 block font-sans font-medium text-ink-4">After</span>
                                {pretty(a.after)}
                              </pre>
                            )}
                          </div>
                        )}
                        {hasDiff && expanded !== a.id && (
                          <span className="ml-1.5 text-[11px] text-ink-4">(click to see the change)</span>
                        )}
                      </Td>
                      <Td className="text-[12px]">{a.actor}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </div>
      </Card>
    </>
  );
}

function pretty(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}
