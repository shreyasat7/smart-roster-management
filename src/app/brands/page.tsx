"use client";

import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, EmptyState, Input, LoadingBlock, Modal,
  PageHeader, Select, StatusBadge, Table, Td, Th, Tr, toast,
} from "@/components/ui";
import { CrudModal, DeleteModal, useCrud, type FieldSpec } from "@/components/app/crud";
import { api } from "@/lib/api";
import { useFetch, useParam } from "@/lib/hooks";
import { CALENDAR_LABELS, dayListLabel, plural, shiftWindow } from "@/lib/format";
import type { Reference } from "@/lib/types";

/**
 * Brands and their processes.
 *
 * The distinction the whole system turns on lives here: a brand's operating
 * calendar is a client commitment, separate from any employee's personal
 * availability, and it is set per process - a brand can run support every day
 * of the year while its retention desk runs Monday to Friday.
 */

interface BrandProcessRow {
  id: string; brandId: string; processId: string; shiftId: string;
  calendarType: string; customOperatingDays: string; minStaffPerDay: number;
  minStaffWeekend: number | null; requiresDedicatedAgent: boolean | null;
  active: boolean; notes: string | null;
  process: { id: string; code: string; name: string; requiresDedicatedAgent: boolean };
  shift: { id: string; code: string; name: string };
  coverageOverrides: { id: string; dayOfWeek: number | null; date: string | null; minStaff: number; note: string | null }[];
  assignments: { id: string; employee: { id: string; name: string; empCode: string; status: string } }[];
}

interface BrandRow {
  id: string; code: string; name: string; podId: string; tier: string; status: string;
  description: string | null;
  pod: { id: string; code: string; name: string };
  brandProcesses: BrandProcessRow[];
}

export default function BrandsPage() {
  const reference = useFetch<Reference>("/reference");
  const [podFilter, setPodFilter] = useParam("pod", "all");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useParam("brand");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<BrandRow | null>(null);
  const [deleting, setDeleting] = useState<BrandRow | null>(null);

  const query = new URLSearchParams();
  if (podFilter !== "all") query.set("podId", podFilter);
  if (q.trim()) query.set("q", q.trim());
  const list = useFetch<{ items: BrandRow[]; total: number }>(`/brands?${query}`, [podFilter, q]);

  const reload = async () => { await Promise.all([list.reload(), reference.reload()]); };
  const crud = useCrud("brands", "Brand", reload);
  const ref = reference.data;

  const fields: FieldSpec[] = useMemo(
    () => [
      { key: "code", label: "Code", type: "text", required: true, half: true, placeholder: "acme" },
      { key: "name", label: "Brand name", type: "text", required: true, half: true },
      {
        key: "podId", label: "Pod", type: "select", required: true, half: true,
        options: (ref?.pods ?? []).map((p) => ({ value: p.id, label: p.name })),
      },
      {
        key: "tier", label: "Tier", type: "select", half: true,
        hint: "Enterprise brands are weighted higher when risk is reported.",
        options: [
          { value: "ENTERPRISE", label: "Enterprise" },
          { value: "GROWTH", label: "Growth" },
          { value: "STARTER", label: "Starter" },
        ],
      },
      {
        key: "status", label: "Status", type: "select", half: true,
        options: [{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }],
      },
      { key: "description", label: "Description", type: "textarea" },
    ],
    [ref],
  );

  if (reference.loading) return <LoadingBlock label="Loading" />;
  const rows = list.data?.items ?? [];
  const selected = rows.find((b) => b.id === selectedId) ?? null;

  return (
    <>
      <PageHeader
        title="Brands & processes"
        description="Client commitments. Each brand runs one or more processes, and each process has its own operating calendar, shift and minimum staffing - which is what makes a roster possible to check."
        actions={<Button variant="primary" onClick={() => setCreating(true)}>Add brand</Button>}
      />

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Input value={q} onChange={setQ} placeholder="Search brand" className="w-[230px]" />
          <Select
            value={podFilter}
            onChange={setPodFilter}
            className="w-[190px]"
            options={[{ value: "all", label: "All pods" }, ...(ref?.pods ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
          <span className="ml-auto text-[12px] text-ink-3">{plural(list.data?.total ?? 0, "brand")}</span>
        </div>
        <div className="p-4">
          {list.loading ? (
            <LoadingBlock />
          ) : rows.length === 0 ? (
            <EmptyState title="No brands match" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={110}>Code</Th>
                  <Th>Brand</Th>
                  <Th width={180}>Pod</Th>
                  <Th width={110}>Tier</Th>
                  <Th align="right" width={100}>Processes</Th>
                  <Th align="right" width={100}>People</Th>
                  <Th width={110}>Resourcing</Th>
                  <Th width={130} />
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => {
                  const people = new Set(
                    b.brandProcesses.flatMap((bp) => bp.assignments.map((a) => a.employee.id)),
                  );
                  return (
                    <Tr key={b.id} selected={b.id === selectedId} onClick={() => setSelectedId(b.id)}>
                      <Td className="nums">{b.code}</Td>
                      <Td className="font-medium text-ink">{b.name}</Td>
                      <Td>{b.pod.name}</Td>
                      <Td><StatusBadge status={b.tier} /></Td>
                      <Td align="right">{b.brandProcesses.length}</Td>
                      <Td align="right">{people.size}</Td>
                      <Td>
                        {people.size === 0 ? (
                          <Badge tone="bad">Unowned</Badge>
                        ) : people.size === 1 ? (
                          <Badge tone="warn">Single resource</Badge>
                        ) : (
                          <Badge tone="good">{people.size} people</Badge>
                        )}
                      </Td>
                      <Td>
                        <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <Button size="sm" onClick={() => setEditing(b)}>Edit</Button>
                          <Button size="sm" variant="ghost" onClick={() => setDeleting(b)}>Delete</Button>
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

      {selected && ref && (
        <BrandDetail brand={selected} reference={ref} onClose={() => setSelectedId("")} onChanged={reload} />
      )}

      <CrudModal
        open={creating}
        title="Add brand"
        description="A new brand has no processes until you add them. Processes carry the calendar and staffing rules."
        fields={fields}
        initial={{ code: "", name: "", podId: ref?.pods[0]?.id ?? "", tier: "GROWTH", status: "ACTIVE", description: "" }}
        submitLabel="Create brand"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />

      {editing && (
        <CrudModal
          open
          title={`Edit ${editing.name}`}
          fields={fields}
          initial={{
            code: editing.code, name: editing.name, podId: editing.podId, tier: editing.tier,
            status: editing.status, description: editing.description ?? "",
          }}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => { await crud.update(editing.id, v); setEditing(null); }}
        />
      )}

      <DeleteModal
        open={Boolean(deleting)}
        what={deleting?.name ?? ""}
        detail={
          <Callout tone="warn">
            If this brand appears on a published roster, deletion is refused. Set it to{" "}
            <strong>Inactive</strong> instead, which stops it being scheduled from now on while
            keeping issued rosters intact.
          </Callout>
        }
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}

function BrandDetail({
  brand,
  reference,
  onClose,
  onChanged,
}: {
  brand: BrandRow;
  reference: Reference;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [editingBp, setEditingBp] = useState<BrandProcessRow | null>(null);
  const [removing, setRemoving] = useState<BrandProcessRow | null>(null);

  const used = new Set(brand.brandProcesses.map((bp) => bp.processId));
  const available = reference.processes.filter((p) => !used.has(p.id));

  const bpFields = (forProcess?: string): FieldSpec[] => [
    ...(forProcess
      ? []
      : ([{
          key: "processId", label: "Process", type: "select", required: true,
          options: available.map((p) => ({ value: p.id, label: p.name })),
        }] as FieldSpec[])),
    {
      key: "shiftId", label: "Shift", type: "select", required: true, half: true,
      options: reference.shifts.map((s) => ({ value: s.id, label: `${s.name} (${shiftWindow(s)})` })),
    },
    {
      key: "calendarType", label: "Operating calendar", type: "select", required: true, half: true,
      hint: "The client's commitment, independent of any employee's availability.",
      options: [
        { value: "ALL_DAYS_365", label: "Every day, holidays included" },
        { value: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", label: "Daily, closed on public holidays" },
        { value: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", label: "Closed Sundays and public holidays" },
        { value: "WEEKDAYS_ONLY", label: "Monday to Friday" },
        { value: "CUSTOM", label: "Custom operating days" },
      ],
    },
    { key: "customOperatingDays", label: "Custom operating days", type: "daylist",
      hint: "Used only when the calendar above is set to Custom." },
    { key: "minStaffPerDay", label: "Minimum staff per day", type: "number", required: true, half: true, min: 1, max: 20 },
    { key: "minStaffWeekend", label: "Minimum on weekends", type: "number", half: true, min: 0, max: 20,
      hint: "Leave blank to use the daily minimum." },
    { key: "active", label: "Actively scheduled", type: "checkbox",
      hint: "Turning this off stops the process being rostered without losing its history." },
    { key: "notes", label: "Notes", type: "textarea" },
  ];

  const createBp = async (v: Record<string, unknown>) => {
    await api.post("/brand-processes", { ...v, brandId: brand.id });
    await onChanged();
    setAdding(false);
    toast("Process added to brand.", "good");
  };

  const updateBp = async (id: string, v: Record<string, unknown>) => {
    await api.patch(`/brand-processes/${id}`, v);
    await onChanged();
    setEditingBp(null);
    toast("Process updated.", "good");
  };

  return (
    <Modal
      open
      onClose={onClose}
      width={840}
      title={brand.name}
      description={`${brand.code} - ${brand.pod.name} - ${brand.tier.toLowerCase()} tier`}
      footer={
        <>
          {available.length > 0 && <Button onClick={() => setAdding(true)}>Add process</Button>}
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <CardHeader
          title="Processes this brand buys"
          description="Each one has its own calendar, shift and staffing minimum. Being assigned to this brand does not make somebody eligible for all of them."
        />
        {brand.brandProcesses.length === 0 ? (
          <EmptyState
            title="No processes configured"
            description="A brand with no processes is never scheduled."
            action={<Button variant="primary" onClick={() => setAdding(true)}>Add the first process</Button>}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Process</Th>
                <Th width={150}>Calendar</Th>
                <Th width={130}>Shift</Th>
                <Th align="right" width={70}>Min</Th>
                <Th width={210}>Assigned to</Th>
                <Th width={120} />
              </tr>
            </thead>
            <tbody>
              {brand.brandProcesses.map((bp) => (
                <Tr key={bp.id}>
                  <Td>
                    <span className="block font-medium text-ink">{bp.process.name}</span>
                    <span className="flex flex-wrap gap-1 pt-0.5">
                      {(bp.requiresDedicatedAgent ?? bp.process.requiresDedicatedAgent) && (
                        <Badge tone="warn" title="One person cannot hold two dedicated desks in overlapping shifts">
                          Dedicated
                        </Badge>
                      )}
                      {!bp.active && <Badge tone="neutral">Not scheduled</Badge>}
                      {bp.coverageOverrides.length > 0 && (
                        <Badge tone="info">{plural(bp.coverageOverrides.length, "override")}</Badge>
                      )}
                    </span>
                  </Td>
                  <Td className="text-[12px]">
                    {CALENDAR_LABELS[bp.calendarType] ?? bp.calendarType}
                    {bp.calendarType === "CUSTOM" && (
                      <span className="block text-[11px] text-ink-4">{dayListLabel(bp.customOperatingDays)}</span>
                    )}
                  </Td>
                  <Td className="text-[12px]">{bp.shift.name}</Td>
                  <Td align="right">
                    {bp.minStaffPerDay}
                    {bp.minStaffWeekend != null && (
                      <span className="block text-[11px] text-ink-4">{bp.minStaffWeekend} wknd</span>
                    )}
                  </Td>
                  <Td className="text-[12px]">
                    {bp.assignments.length === 0 ? (
                      <Badge tone="bad">Nobody</Badge>
                    ) : (
                      <>
                        {bp.assignments.map((a) => a.employee.name).join(", ")}
                        {bp.assignments.length === 1 && <Badge tone="warn" className="ml-1.5">Sole</Badge>}
                      </>
                    )}
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" onClick={() => setEditingBp(bp)}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(bp)}>Remove</Button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}

        <Callout tone="neutral">
          <strong>Calendars are client commitments.</strong> A public holiday closes a process only
          if its calendar observes holidays, and an employee gets a holiday off only when every
          process they serve is closed that day.
        </Callout>
      </div>

      <CrudModal
        open={adding}
        title={`Add a process to ${brand.name}`}
        fields={bpFields()}
        initial={{
          processId: available[0]?.id ?? "", shiftId: reference.shifts[0]?.id ?? "",
          calendarType: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", customOperatingDays: "1,2,3,4,5",
          minStaffPerDay: 1, minStaffWeekend: "", active: true, notes: "",
        }}
        submitLabel="Add process"
        onClose={() => setAdding(false)}
        onSubmit={createBp}
      />

      {editingBp && (
        <CrudModal
          open
          title={`${brand.name} / ${editingBp.process.name}`}
          fields={bpFields(editingBp.processId)}
          initial={{
            shiftId: editingBp.shiftId, calendarType: editingBp.calendarType,
            customOperatingDays: editingBp.customOperatingDays,
            minStaffPerDay: editingBp.minStaffPerDay,
            minStaffWeekend: editingBp.minStaffWeekend ?? "",
            active: editingBp.active, notes: editingBp.notes ?? "",
          }}
          onClose={() => setEditingBp(null)}
          onSubmit={(v) => updateBp(editingBp.id, v)}
        />
      )}

      <DeleteModal
        open={Boolean(removing)}
        what={removing ? `${brand.name} / ${removing.process.name}` : ""}
        detail={
          <Callout tone="warn">
            If this appears on any roster, removal is refused. Untick{" "}
            <strong>Actively scheduled</strong> instead.
          </Callout>
        }
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          // Thrown errors must reach DeleteModal so it can show the server's
          // refusal; wrapping this in another error handler would swallow it.
          await api.del(`/brand-processes/${removing!.id}`);
          await onChanged();
          setRemoving(null);
          toast("Process removed from brand.", "good");
        }}
      />
    </Modal>
  );
}
