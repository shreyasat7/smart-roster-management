"use client";

import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, EmptyState, LoadingBlock, PageHeader, Select,
  StatTile, Table, Td, Th, Tr,
} from "@/components/ui";
import { CrudModal, DeleteModal, useCrud, type FieldSpec } from "@/components/app/crud";
import { useFetch, useParam } from "@/lib/hooks";
import { plural } from "@/lib/format";
import type { Reference } from "@/lib/types";

/**
 * Assignment management - who owns which client process.
 *
 * This is the single most consequential table in the system: it is what makes
 * a brand "single-resource" or not, and therefore what determines whether one
 * person's absence costs a client their cover. The page leads with that
 * number rather than burying it.
 */

interface AssignmentRow {
  id: string; employeeId: string; brandProcessId: string; isPrimary: boolean;
  effectiveFrom: string; effectiveTo: string | null;
  employee: { id: string; name: string; empCode: string; podId: string; status: string };
  brandProcess: {
    id: string;
    brand: { id: string; code: string; name: string; tier: string };
    process: { id: string; code: string; name: string };
    shift: { id: string; code: string; name: string };
  };
}

export default function AssignmentsPage() {
  const reference = useFetch<Reference>("/reference");
  const [employeeFilter, setEmployeeFilter] = useParam("employee", "all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<AssignmentRow | null>(null);

  const list = useFetch<{ items: AssignmentRow[]; total: number }>(
    `/assignments${employeeFilter !== "all" ? `?employeeId=${employeeFilter}` : ""}`,
    [employeeFilter],
  );

  const reload = async () => { await Promise.all([list.reload(), reference.reload()]); };
  const crud = useCrud("assignments", "Assignment", reload);
  const ref = reference.data;

  const rows = useMemo(
    () =>
      (list.data?.items ?? [])
        .filter((a) => brandFilter === "all" || a.brandProcess.brand.id === brandFilter)
        .sort(
          (a, b) =>
            a.brandProcess.brand.name.localeCompare(b.brandProcess.brand.name) ||
            a.brandProcess.process.name.localeCompare(b.brandProcess.process.name),
        ),
    [list.data, brandFilter],
  );

  // Ownership counts come from the reference feed, which carries every
  // brand-process with its assignment count.
  const ownership = useMemo(() => {
    const active = (ref?.brandProcesses ?? []).filter((bp) => bp.active);
    const sole = active.filter((bp) => (bp._count?.assignments ?? 0) === 1);
    const unowned = active.filter((bp) => (bp._count?.assignments ?? 0) === 0);
    const multi = active.filter((bp) => (bp._count?.assignments ?? 0) > 1);
    const byBrand = new Map<string, Set<string>>();
    for (const a of list.data?.items ?? []) {
      const set = byBrand.get(a.brandProcess.brand.id) ?? new Set();
      set.add(a.employeeId);
      byBrand.set(a.brandProcess.brand.id, set);
    }
    const singleBrand = [...byBrand.values()].filter((s) => s.size === 1).length;
    return { active, sole, unowned, multi, singleBrand, brandCount: byBrand.size };
  }, [ref, list.data]);

  const fields: FieldSpec[] = useMemo(
    () => [
      {
        key: "employeeId", label: "Employee", type: "select", required: true,
        options: (ref?.employees ?? [])
          .filter((e) => e.status === "ACTIVE")
          .map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })),
      },
      {
        key: "brandProcessId", label: "Client process", type: "select", required: true,
        hint: "Assigning someone to a brand does not make them eligible for its other processes - each one is assigned separately.",
        options: (ref?.brandProcesses ?? [])
          .filter((bp) => bp.active)
          .map((bp) => ({
            value: bp.id,
            label: `${bp.brand.name} / ${bp.process.name} (${bp._count?.assignments ?? 0} assigned)`,
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      },
      { key: "effectiveFrom", label: "Effective from", type: "date", required: true, half: true },
      { key: "effectiveTo", label: "Effective to", type: "date", half: true, hint: "Leave blank for open-ended." },
    ],
    [ref],
  );

  if (reference.loading) return <LoadingBlock label="Loading" />;

  return (
    <>
      <PageHeader
        title="Assignments"
        description="Who owns which client process. This is the table that decides how fragile the operation is: a process with one owner loses cover the moment that person is away."
        actions={<Button variant="primary" onClick={() => setCreating(true)}>Add assignment</Button>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Client processes" value={ownership.active.length} sub="Active brand-process pairs" />
        <StatTile
          label="Single owner"
          value={ownership.sole.length}
          tone="warn"
          sub={`${Math.round((ownership.sole.length / Math.max(ownership.active.length, 1)) * 100)}% of client processes depend on one person`}
        />
        <StatTile label="Shared" value={ownership.multi.length} tone="good" sub="Two or more people can cover" />
        <StatTile
          label="Unowned"
          value={ownership.unowned.length}
          tone={ownership.unowned.length ? "bad" : "good"}
          sub={ownership.unowned.length ? "No roster can cover these" : "Every process has an owner"}
        />
      </div>

      {ownership.unowned.length > 0 && (
        <Callout tone="bad" className="mt-4" title="These client processes have nobody assigned">
          <ul className="mt-1 list-inside list-disc">
            {ownership.unowned.map((bp) => (
              <li key={bp.id}>{bp.brand.name} / {bp.process.name}</li>
            ))}
          </ul>
        </Callout>
      )}

      <Card className="mt-5" pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Select
            value={employeeFilter}
            onChange={setEmployeeFilter}
            className="w-[230px]"
            options={[
              { value: "all", label: "All employees" },
              ...(ref?.employees ?? []).map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })),
            ]}
          />
          <Select
            value={brandFilter}
            onChange={setBrandFilter}
            className="w-[210px]"
            options={[
              { value: "all", label: "All brands" },
              ...(ref?.brands ?? []).map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
          <span className="ml-auto text-[12px] text-ink-3">{plural(rows.length, "assignment")}</span>
        </div>
        <div className="p-4">
          {list.loading ? (
            <LoadingBlock />
          ) : rows.length === 0 ? (
            <EmptyState title="No assignments match these filters" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Client process</Th>
                  <Th width={110}>Tier</Th>
                  <Th width={210}>Employee</Th>
                  <Th width={140}>Shift</Th>
                  <Th width={110}>From</Th>
                  <Th width={120}>Ownership</Th>
                  <Th width={90} />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const bp = ref?.brandProcesses.find((x) => x.id === a.brandProcessId);
                  const count = bp?._count?.assignments ?? 0;
                  return (
                    <Tr key={a.id}>
                      <Td className="text-ink">
                        {a.brandProcess.brand.name}
                        <span className="text-ink-4"> / {a.brandProcess.process.name}</span>
                      </Td>
                      <Td>
                        <Badge tone={a.brandProcess.brand.tier === "ENTERPRISE" ? "accent" : "neutral"}>
                          {a.brandProcess.brand.tier.toLowerCase()}
                        </Badge>
                      </Td>
                      <Td>
                        {a.employee.name}
                        <span className="nums ml-1.5 text-[11px] text-ink-4">{a.employee.empCode}</span>
                      </Td>
                      <Td className="text-[12px]">{a.brandProcess.shift.name}</Td>
                      <Td className="nums text-[12px]">{a.effectiveFrom}</Td>
                      <Td>
                        {count === 1 ? (
                          <Badge tone="warn" title="Only this person can cover it">Sole owner</Badge>
                        ) : (
                          <Badge tone="good">{count} people</Badge>
                        )}
                      </Td>
                      <Td>
                        <div className="flex justify-end">
                          <Button size="sm" variant="ghost" onClick={() => setDeleting(a)}>Remove</Button>
                        </div>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </div>
      </Card>

      <CrudModal
        open={creating}
        title="Add assignment"
        description="Assignments are per client process, never per brand. Adding a second owner is the most direct way to remove a single point of failure."
        fields={fields}
        initial={{
          employeeId: "", brandProcessId: "",
          effectiveFrom: new Date().toISOString().slice(0, 10), effectiveTo: "",
        }}
        submitLabel="Create assignment"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />

      <DeleteModal
        open={Boolean(deleting)}
        what={
          deleting
            ? `${deleting.employee.name} from ${deleting.brandProcess.brand.name} / ${deleting.brandProcess.process.name}`
            : ""
        }
        detail={
          <Callout tone="warn">
            To model a temporary absence, record leave or an availability exception instead. That
            keeps the ownership in place and lets the engine look for backup cover, rather than
            leaving the client process unowned.
          </Callout>
        }
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}
