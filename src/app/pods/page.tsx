"use client";

import { useMemo, useState } from "react";
import {
  Badge, Button, Card, EmptyState, LoadingBlock, PageHeader, Table, Td, Th, Tr,
} from "@/components/ui";
import { CrudModal, DeleteModal, useCrud, type FieldSpec } from "@/components/app/crud";
import { useFetch } from "@/lib/hooks";
import { plural } from "@/lib/format";
import type { Reference } from "@/lib/types";

/** Pods: the team a brand and its people belong to, and who leads it. */

interface PodRow {
  id: string; code: string; name: string; description: string | null; podLeadId: string | null;
  podLead: { id: string; name: string; empCode: string } | null;
  _count: { employees: number; brands: number };
}

export default function PodsPage() {
  const list = useFetch<{ items: PodRow[]; total: number }>("/pods");
  const reference = useFetch<Reference>("/reference");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<PodRow | null>(null);
  const [deleting, setDeleting] = useState<PodRow | null>(null);

  const reload = async () => { await list.reload(); };
  const crud = useCrud("pods", "Pod", reload);

  const fields: FieldSpec[] = useMemo(
    () => [
      { key: "code", label: "Code", type: "text", required: true, half: true, placeholder: "pod-echo" },
      { key: "name", label: "Name", type: "text", required: true, half: true },
      {
        key: "podLeadId", label: "Pod lead", type: "select", placeholder: "No lead assigned",
        hint: "A pod lead is an employee like any other and is still rostered.",
        options: (reference.data?.employees ?? []).map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })),
      },
      { key: "description", label: "Description", type: "textarea" },
    ],
    [reference.data],
  );

  if (list.loading || reference.loading) return <LoadingBlock label="Loading pods" />;
  const rows = list.data?.items ?? [];

  return (
    <>
      <PageHeader
        title="Pods"
        description="Operational teams. Each brand belongs to a pod, and each employee sits in one. Pods are how work is owned and escalated, not a scheduling constraint in themselves."
        actions={<Button variant="primary" onClick={() => setCreating(true)}>Add pod</Button>}
      />

      <Card pad={false}>
        <div className="p-4">
          {rows.length === 0 ? (
            <EmptyState title="No pods yet" action={<Button variant="primary" onClick={() => setCreating(true)}>Add the first pod</Button>} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={130}>Code</Th>
                  <Th>Name</Th>
                  <Th width={200}>Pod lead</Th>
                  <Th align="right" width={110}>Employees</Th>
                  <Th align="right" width={90}>Brands</Th>
                  <Th>Description</Th>
                  <Th width={130} />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <Tr key={p.id}>
                    <Td className="nums">{p.code}</Td>
                    <Td className="font-medium text-ink">{p.name}</Td>
                    <Td>
                      {p.podLead ? (
                        <>
                          {p.podLead.name}
                          <span className="nums ml-1.5 text-[11px] text-ink-4">{p.podLead.empCode}</span>
                        </>
                      ) : (
                        <Badge tone="warn">No lead</Badge>
                      )}
                    </Td>
                    <Td align="right">{p._count.employees}</Td>
                    <Td align="right">
                      {p._count.brands === 0 ? <Badge tone="neutral">Bench</Badge> : p._count.brands}
                    </Td>
                    <Td className="text-[12px] text-ink-3">{p.description}</Td>
                    <Td>
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" onClick={() => setEditing(p)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(p)}>Delete</Button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </Card>

      <CrudModal
        open={creating}
        title="Add pod"
        fields={fields}
        initial={{ code: "", name: "", podLeadId: "", description: "" }}
        submitLabel="Create pod"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />

      {editing && (
        <CrudModal
          open
          title={`Edit ${editing.name}`}
          fields={fields}
          initial={{
            code: editing.code, name: editing.name,
            podLeadId: editing.podLeadId ?? "", description: editing.description ?? "",
          }}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => { await crud.update(editing.id, v); setEditing(null); }}
        />
      )}

      <DeleteModal
        open={Boolean(deleting)}
        what={deleting?.name ?? ""}
        detail={
          deleting ? (
            <p className="text-[13px] text-ink-2">
              This pod holds {plural(deleting._count.employees, "employee")} and{" "}
              {plural(deleting._count.brands, "brand")}. They must be moved elsewhere first.
            </p>
          ) : null
        }
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}
