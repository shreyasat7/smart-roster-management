"use client";

import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, EmptyState, Input, LoadingBlock,
  Modal, PageHeader, Select, StatusBadge, Table, Td, Th, Tr, toast,
} from "@/components/ui";
import { CrudModal, DeleteModal, useCrud, type FieldSpec } from "@/components/app/crud";
import { api } from "@/lib/api";
import { useAction, useFetch, useParam } from "@/lib/hooks";
import { dayListLabel, plural, shiftWindow } from "@/lib/format";
import type { Reference } from "@/lib/types";

/**
 * Employee management.
 *
 * The important distinction this page makes visible: an assignment is who a
 * person is rostered on day to day, while a skill only makes them eligible to
 * be asked. Being assigned to a brand does not imply being able to run every
 * process for it - that is configured per brand-process, and shown as such.
 */

interface EmployeeRow {
  id: string; empCode: string; name: string; email: string; podId: string;
  role: string; status: string; joinDate: string;
  maxDailyAssignments: number; maxConsecutiveWorkDays: number; weeklyOffQuota: number;
  preferredWeeklyOffs: string; preferredShiftId: string | null; avoidWeekendWork: boolean;
  notes: string | null;
  pod: { id: string; code: string; name: string };
  preferredShift: { id: string; code: string; name: string } | null;
  skills: { id: string; processId: string; level: number; process: { id: string; code: string; name: string } }[];
  weeklyOffRules: { id: string; dayOfWeek: number; kind: string }[];
  assignments: {
    id: string; brandProcessId: string; isPrimary: boolean; effectiveFrom: string; effectiveTo: string | null;
    brandProcess: {
      id: string;
      brand: { id: string; code: string; name: string; tier: string };
      process: { id: string; code: string; name: string };
      shift: { id: string; code: string; name: string };
    };
  }[];
}

export default function EmployeesPage() {
  const reference = useFetch<Reference>("/reference");
  const [podFilter, setPodFilter] = useParam("pod", "all");
  const [status, setStatus] = useParam("status", "all");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useParam("employee");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [deleting, setDeleting] = useState<EmployeeRow | null>(null);

  const query = new URLSearchParams();
  if (podFilter !== "all") query.set("podId", podFilter);
  if (status !== "all") query.set("status", status);
  if (q.trim()) query.set("q", q.trim());
  const list = useFetch<{ items: EmployeeRow[]; total: number }>(
    `/employees?${query.toString()}`,
    [podFilter, status, q],
  );

  const reload = async () => { await list.reload(); };
  const crud = useCrud("employees", "Employee", reload);
  const ref = reference.data;

  const fields: FieldSpec[] = useMemo(
    () => [
      { key: "empCode", label: "Employee code", type: "text", required: true, half: true, placeholder: "DS-040" },
      { key: "name", label: "Full name", type: "text", required: true, half: true },
      { key: "email", label: "Email", type: "email", required: true, half: true },
      { key: "joinDate", label: "Joined on", type: "date", required: true, half: true,
        hint: "Nothing is rostered before this date." },
      { key: "podId", label: "Pod", type: "select", required: true, half: true,
        options: (ref?.pods ?? []).map((p) => ({ value: p.id, label: p.name })) },
      { key: "role", label: "Role", type: "select", half: true,
        options: [
          { value: "AGENT", label: "Agent" },
          { value: "POD_LEAD", label: "Pod lead" },
          { value: "MANAGER", label: "Manager" },
        ] },
      { key: "status", label: "Status", type: "select", half: true,
        options: [{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }] },
      { key: "preferredShiftId", label: "Preferred shift", type: "select", half: true, placeholder: "No preference",
        options: (ref?.shifts ?? []).map((s) => ({ value: s.id, label: `${s.name} (${shiftWindow(s)})` })) },
      { key: "weeklyOffQuota", label: "Weekly off days", type: "number", half: true, min: 0, max: 3,
        hint: "Off days owed per full week." },
      { key: "maxConsecutiveWorkDays", label: "Max days in a row", type: "number", half: true, min: 1, max: 31,
        hint: "Exceeding this is reported, never silently allowed." },
      { key: "maxDailyAssignments", label: "Max desks per day", type: "number", half: true, min: 1, max: 8,
        hint: "How many client processes they can hold in one day." },
      { key: "preferredWeeklyOffs", label: "Preferred off days", type: "daylist",
        hint: "A preference, not a rule. Client coverage outranks it, and any miss is reported." },
      { key: "avoidWeekendWork", label: "Prefers to avoid weekend work", type: "checkbox" },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
    [ref],
  );

  if (reference.loading) return <LoadingBlock label="Loading" />;

  const rows = list.data?.items ?? [];
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  return (
    <>
      <PageHeader
        title="Employees"
        description="People, their working rules and what they are qualified to do. An assignment is day-to-day ownership; a skill only makes someone eligible to be asked as backup."
        actions={<Button variant="primary" onClick={() => setCreating(true)}>Add employee</Button>}
      />

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Input value={q} onChange={setQ} placeholder="Search name, code or email" className="w-[250px]" />
          <Select
            value={podFilter}
            onChange={setPodFilter}
            className="w-[190px]"
            options={[{ value: "all", label: "All pods" }, ...(ref?.pods ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
          <Select
            value={status}
            onChange={setStatus}
            className="w-[150px]"
            options={[
              { value: "all", label: "Any status" },
              { value: "ACTIVE", label: "Active" },
              { value: "INACTIVE", label: "Inactive" },
            ]}
          />
          <span className="ml-auto text-[12px] text-ink-3">{plural(list.data?.total ?? 0, "employee")}</span>
        </div>

        <div className="p-4">
          {list.loading ? (
            <LoadingBlock />
          ) : rows.length === 0 ? (
            <EmptyState title="No employees match" description="Try clearing a filter." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={90}>Code</Th>
                  <Th>Name</Th>
                  <Th width={180}>Pod</Th>
                  <Th width={110}>Role</Th>
                  <Th align="right" width={110}>Assignments</Th>
                  <Th align="right" width={80}>Skills</Th>
                  <Th width={140}>Preferred off</Th>
                  <Th width={100}>Status</Th>
                  <Th width={130} />
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <Tr key={e.id} selected={e.id === selectedId} onClick={() => setSelectedId(e.id)}>
                    <Td className="nums">{e.empCode}</Td>
                    <Td>
                      <span className="block font-medium text-ink">{e.name}</span>
                      <span className="block text-[11px] text-ink-4">{e.email}</span>
                    </Td>
                    <Td>{e.pod.name}</Td>
                    <Td>{e.role === "POD_LEAD" ? <Badge tone="accent">Pod lead</Badge> : e.role.toLowerCase()}</Td>
                    <Td align="right">
                      {e.assignments.length === 0 ? (
                        <Badge tone="neutral" title="No standing assignment - available as backup cover">
                          Bench
                        </Badge>
                      ) : (
                        e.assignments.length
                      )}
                    </Td>
                    <Td align="right">{e.skills.length}</Td>
                    <Td className="text-[12px]">{dayListLabel(e.preferredWeeklyOffs)}</Td>
                    <Td><StatusBadge status={e.status} /></Td>
                    <Td>
                      <div className="flex justify-end gap-1.5" onClick={(ev) => ev.stopPropagation()}>
                        <Button size="sm" onClick={() => setEditing(e)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(e)}>Delete</Button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </Card>

      {selected && (
        <EmployeeDetail
          employee={selected}
          reference={ref!}
          onClose={() => setSelectedId("")}
          onChanged={reload}
        />
      )}

      <CrudModal
        open={creating}
        title="Add employee"
        description="New employees start with no assignments. Give them skills and assignments next."
        fields={fields}
        initial={{
          empCode: "", name: "", email: "", podId: ref?.pods[0]?.id ?? "", role: "AGENT",
          status: "ACTIVE", joinDate: new Date().toISOString().slice(0, 10),
          weeklyOffQuota: 1, maxConsecutiveWorkDays: 6, maxDailyAssignments: 3,
          preferredWeeklyOffs: "0", preferredShiftId: "", avoidWeekendWork: false, notes: "",
        }}
        submitLabel="Create employee"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />

      {editing && (
        <CrudModal
          open
          title={`Edit ${editing.name}`}
          fields={fields}
          initial={{
            empCode: editing.empCode, name: editing.name, email: editing.email, podId: editing.podId,
            role: editing.role, status: editing.status, joinDate: editing.joinDate,
            weeklyOffQuota: editing.weeklyOffQuota, maxConsecutiveWorkDays: editing.maxConsecutiveWorkDays,
            maxDailyAssignments: editing.maxDailyAssignments, preferredWeeklyOffs: editing.preferredWeeklyOffs,
            preferredShiftId: editing.preferredShiftId ?? "", avoidWeekendWork: editing.avoidWeekendWork,
            notes: editing.notes ?? "",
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
            <Callout tone="warn">
              Setting someone to <strong>Inactive</strong> is usually better: it stops them being
              rostered from now on while keeping their history on rosters already published.
            </Callout>
          ) : null
        }
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}

function EmployeeDetail({
  employee,
  reference,
  onClose,
  onChanged,
}: {
  employee: EmployeeRow;
  reference: Reference;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [processId, setProcessId] = useState("");
  const [level, setLevel] = useState("2");
  const [offDay, setOffDay] = useState("0");
  const [offKind, setOffKind] = useState("PREFERRED");
  const { busy, run } = useAction();

  const addSkill = () =>
    run(() => api.post("/skills", { employeeId: employee.id, processId, level: Number(level) }), {
      onSuccess: async () => { await onChanged(); setProcessId(""); toast("Skill added.", "good"); },
      onError: (e) => toast(e.message, "bad"),
    });

  const removeSkill = (id: string) =>
    run(() => api.del(`/skills/${id}`), {
      onSuccess: async () => { await onChanged(); toast("Skill removed.", "good"); },
      onError: (e) => toast(e.message, "bad"),
    });

  const addOffRule = () =>
    run(() => api.post("/weekly-off-rules", { employeeId: employee.id, dayOfWeek: Number(offDay), kind: offKind }), {
      onSuccess: async () => { await onChanged(); toast("Weekly-off rule added.", "good"); },
      onError: (e) => toast(e.message, "bad"),
    });

  const removeOffRule = (id: string) =>
    run(() => api.del(`/weekly-off-rules/${id}`), {
      onSuccess: async () => { await onChanged(); toast("Rule removed.", "good"); },
      onError: (e) => toast(e.message, "bad"),
    });

  const unskilled = reference.processes.filter(
    (p) => !employee.skills.some((s) => s.processId === p.id),
  );

  return (
    <Modal open onClose={onClose} width={700} title={employee.name}
      description={`${employee.empCode} - ${employee.pod.name}`}
      footer={<Button onClick={onClose}>Close</Button>}>
      <div className="grid gap-5">
        <section>
          <CardHeader
            title="Standing assignments"
            description="Day-to-day ownership. These are what the engine rosters by default."
          />
          <div className="mt-2.5">
            {employee.assignments.length === 0 ? (
              <Callout tone="neutral">
                No standing assignments. This person sits on the shared bench and is available to
                cover other people&rsquo;s desks - which is what makes the rest of the roster
                survivable.
              </Callout>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Client process</Th>
                    <Th width={120}>Shift</Th>
                    <Th width={110}>From</Th>
                  </tr>
                </thead>
                <tbody>
                  {employee.assignments.map((a) => (
                    <Tr key={a.id}>
                      <Td className="text-ink">
                        {a.brandProcess.brand.name}
                        <span className="text-ink-4"> / {a.brandProcess.process.name}</span>
                        {a.brandProcess.brand.tier === "ENTERPRISE" && (
                          <Badge tone="accent" className="ml-1.5">Enterprise</Badge>
                        )}
                      </Td>
                      <Td className="text-[12px]">{a.brandProcess.shift.name}</Td>
                      <Td className="nums text-[12px]">{a.effectiveFrom}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </div>
        </section>

        <section>
          <CardHeader
            title="Process skills"
            description="Eligibility only. A skill lets this person be offered as backup cover; it does not put them on a roster."
          />
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {employee.skills.length === 0 && (
              <span className="text-[12px] text-ink-3">No skills recorded.</span>
            )}
            {employee.skills.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1">
                <Badge tone="neutral">
                  {s.process.name} &middot; {["", "basic", "proficient", "expert"][s.level] ?? s.level}
                </Badge>
                <button
                  onClick={() => removeSkill(s.id)}
                  disabled={busy}
                  aria-label={`Remove ${s.process.name} skill`}
                  className="text-ink-4 hover:text-bad"
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
              </span>
            ))}
          </div>
          {unskilled.length > 0 && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Select
                value={processId}
                onChange={setProcessId}
                placeholder="Add a skill"
                className="w-[220px]"
                options={unskilled.map((p) => ({ value: p.id, label: p.name }))}
              />
              <Select
                value={level}
                onChange={setLevel}
                className="w-[140px]"
                options={[
                  { value: "1", label: "Basic" },
                  { value: "2", label: "Proficient" },
                  { value: "3", label: "Expert" },
                ]}
              />
              <Button onClick={addSkill} busy={busy} disabled={!processId}>Add</Button>
            </div>
          )}
        </section>

        <section>
          <CardHeader
            title="Weekly-off rules"
            description="A fixed rule is a hard constraint the engine will never break. A preference is honoured when client coverage allows, and every miss is reported."
          />
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {employee.weeklyOffRules.length === 0 && (
              <span className="text-[12px] text-ink-3">
                No contractual rules. The soft preference above is used instead.
              </span>
            )}
            {employee.weeklyOffRules.map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1">
                <Badge tone={r.kind === "FIXED" ? "bad" : "neutral"}>
                  {dayListLabel(String(r.dayOfWeek))} &middot; {r.kind === "FIXED" ? "contractual" : "preferred"}
                </Badge>
                <button
                  onClick={() => removeOffRule(r.id)}
                  disabled={busy}
                  aria-label="Remove rule"
                  className="text-ink-4 hover:text-bad"
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
              </span>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Select
              value={offDay}
              onChange={setOffDay}
              className="w-[150px]"
              options={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => ({
                value: String(i), label: d,
              }))}
            />
            <Select
              value={offKind}
              onChange={setOffKind}
              className="w-[180px]"
              options={[
                { value: "PREFERRED", label: "Preference (soft)" },
                { value: "FIXED", label: "Contractual (hard)" },
              ]}
            />
            <Button onClick={addOffRule} busy={busy}>Add rule</Button>
          </div>
        </section>
      </div>
    </Modal>
  );
}
