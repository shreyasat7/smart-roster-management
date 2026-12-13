"use client";

import { useEffect, useState } from "react";
import {
  Button, Callout, Card, CardHeader, Checkbox, Field, Input, KeyValue,
  LoadingBlock, PageHeader, Table, Td, Th, Tr, toast,
} from "@/components/ui";
import { CrudModal, DeleteModal, useCrud, type FieldSpec } from "@/components/app/crud";
import { api } from "@/lib/api";
import { useAction, useFetch } from "@/lib/hooks";
import { minutesToTime, plural, shiftWindow } from "@/lib/format";

/**
 * Scheduling rule configuration.
 *
 * Every number the engine trades off is editable here rather than buried in
 * code, because the right answer depends on the operation. What is not
 * editable is the separation between hard and soft: no setting on this page
 * lets a preference override a client commitment.
 */

interface Config {
  id: string;
  weeklyOffQuotaDefault: number;
  maxConsecutiveWorkDaysDefault: number;
  maxDailyAssignmentsDefault: number;
  enforceWeeklyOffQuota: boolean;
  allowSkillPoolBackfill: boolean;
  grantIdleDaysAsOff: boolean;
  weightFairness: number;
  weightPreference: number;
  weightConsecutive: number;
  weightWeekend: number;
  updatedAt: string;
}

const EDITABLE: (keyof Config)[] = [
  "weeklyOffQuotaDefault", "maxConsecutiveWorkDaysDefault", "maxDailyAssignmentsDefault",
  "enforceWeeklyOffQuota", "allowSkillPoolBackfill", "grantIdleDaysAsOff",
  "weightFairness", "weightPreference", "weightConsecutive", "weightWeekend",
];

interface ProcessRow {
  id: string; code: string; name: string; description: string | null;
  requiresDedicatedAgent: boolean; defaultMinStaff: number;
  _count: { brandProcesses: number; employeeSkills: number };
}

interface ShiftRow {
  id: string; code: string; name: string; startMinute: number; endMinute: number;
  _count: { brandProcesses: number };
}

export default function RulesPage() {
  const config = useFetch<Config>("/config");
  const processes = useFetch<{ items: ProcessRow[] }>("/processes");
  const shifts = useFetch<{ items: ShiftRow[] }>("/shifts");

  if (config.loading) return <LoadingBlock label="Loading rules" />;
  if (!config.data) return <Callout tone="bad" title="Could not load the rule configuration" />;

  return (
    <>
      <PageHeader
        title="Scheduling rules"
        description="The defaults the engine works from. Individual employees and client processes can override most of these; what cannot be changed here is that client commitments outrank personal preferences."
      />

      <ConfigCard config={config.data} onSaved={async () => { await config.reload(); }} />

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <ProcessesCard data={processes} />
        <ShiftsCard data={shifts} />
      </div>

      <Card className="mt-4">
        <CardHeader
          title="What the engine treats as non-negotiable"
          description="These are hard constraints. No configuration on this page relaxes them - a roster that breaks one of them is reported as invalid and cannot be published."
        />
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <KeyValue
            items={[
              { label: "Approved leave", value: "Never rostered over" },
              { label: "Contractual weekly off", value: "Never rostered over, unless an availability override exists for that exact day" },
              { label: "Consumed comp-off", value: "Treated as approved leave" },
              { label: "Recorded unavailability", value: "Never rostered over" },
              { label: "Before joining date", value: "Never rostered" },
            ]}
          />
          <KeyValue
            items={[
              { label: "Process eligibility", value: "Only an assignment or a recorded skill makes somebody eligible" },
              { label: "Dedicated desks", value: "One person cannot hold two in overlapping shifts" },
              { label: "One shift per day", value: "Nobody is rostered on two shifts in a day" },
              { label: "Brand calendars", value: "Nobody is rostered on a day the client process is closed" },
              { label: "Minimum staffing", value: "Reported as a violation when unmet, never hidden" },
            ]}
          />
        </div>
        <Callout tone="neutral" className="mt-3.5">
          <strong>Soft constraints</strong> - preferred weekly-off weekday, weekend avoidance,
          even load, consecutive-day limits and shift preference - are honoured when client
          coverage allows and reported as trade-offs when it does not. The engine never silently
          drops one.
        </Callout>
      </Card>
    </>
  );
}

function ConfigCard({ config, onSaved }: { config: Config; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState(config);
  const { busy, run } = useAction();

  useEffect(() => setDraft(config), [config]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(config);
  const set = <K extends keyof Config>(k: K, v: Config[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const save = () =>
    run(
      () => api.patch("/config", Object.fromEntries(EDITABLE.map((k) => [k, draft[k]]))),
      {
        onSuccess: async () => {
          await onSaved();
          toast("Rules saved. Regenerate a roster to apply them.", "good");
        },
        onError: (e) => toast(e.message, "bad"),
      },
    );

  return (
    <Card>
      <div className="flex flex-wrap items-start gap-3">
        <CardHeader
          title="Engine defaults"
          description="Applied to anyone without a personal override. Changing these affects the next roster you generate, never one already published."
          className="mr-auto"
        />
        <div className="flex gap-2">
          {dirty && <Button variant="ghost" onClick={() => setDraft(config)}>Discard</Button>}
          <Button variant="primary" onClick={save} busy={busy} disabled={!dirty}>
            Save rules
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Field label="Weekly off days" hint="Off days each person is owed per full week.">
          <Input
            type="number" min={0} max={3}
            value={draft.weeklyOffQuotaDefault}
            onChange={(v) => set("weeklyOffQuotaDefault", Number(v))}
          />
        </Field>
        <Field label="Max days in a row" hint="A longer unbroken stretch is reported as a trade-off.">
          <Input
            type="number" min={1} max={31}
            value={draft.maxConsecutiveWorkDaysDefault}
            onChange={(v) => set("maxConsecutiveWorkDaysDefault", Number(v))}
          />
        </Field>
        <Field label="Max desks per person per day" hint="How many client processes one person can hold in a day.">
          <Input
            type="number" min={1} max={8}
            value={draft.maxDailyAssignmentsDefault}
            onChange={(v) => set("maxDailyAssignmentsDefault", Number(v))}
          />
        </Field>
      </div>

      <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2">
        <Checkbox
          checked={draft.allowSkillPoolBackfill}
          onChange={(v) => set("allowSkillPoolBackfill", v)}
          label="Use skilled employees as backup cover"
          hint="When the assigned owner is away, let a qualified colleague cover. Turning this off means a sole owner's absence always becomes an uncovered client-day."
        />
        <Checkbox
          checked={draft.enforceWeeklyOffQuota}
          onChange={(v) => set("enforceWeeklyOffQuota", v)}
          label="Treat the weekly-off quota as a requirement"
          hint="On, a week short of its off days is a hard violation that blocks publishing. Off, it is reported as a trade-off."
        />
        <Checkbox
          checked={draft.grantIdleDaysAsOff}
          onChange={(v) => set("grantIdleDaysAsOff", v)}
          label="Mark days with no work as off days"
          hint="If nothing a person serves is open that day, record it as an off day rather than an idle working day."
        />
      </div>

      <div className="mt-4 border-t pt-4">
        <CardHeader
          title="Soft-constraint weights"
          description="How the engine ranks otherwise equivalent rosters, and how alternative strategies are scored. These never let a preference beat a client commitment - they only decide between options that all satisfy the hard constraints."
        />
        <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Even workload" hint="Spreading days worked across the team.">
            <Input
              type="number" min={0} max={100}
              value={draft.weightFairness}
              onChange={(v) => set("weightFairness", Number(v))}
            />
          </Field>
          <Field label="Off-day preference" hint="Landing offs on the weekday somebody asked for.">
            <Input
              type="number" min={0} max={100}
              value={draft.weightPreference}
              onChange={(v) => set("weightPreference", Number(v))}
            />
          </Field>
          <Field label="Consecutive-day limits" hint="Avoiding long unbroken stretches.">
            <Input
              type="number" min={0} max={100}
              value={draft.weightConsecutive}
              onChange={(v) => set("weightConsecutive", Number(v))}
            />
          </Field>
          <Field label="Weekend relief" hint="Sharing weekend work rather than concentrating it.">
            <Input
              type="number" min={0} max={100}
              value={draft.weightWeekend}
              onChange={(v) => set("weightWeekend", Number(v))}
            />
          </Field>
        </div>
        <p className="mt-2.5 text-[12px] text-ink-3">
          Weights currently total {draft.weightFairness + draft.weightPreference + draft.weightConsecutive + draft.weightWeekend}.
          They are used relative to one another, so they do not have to add up to 100.
        </p>
      </div>

      {dirty && (
        <Callout tone="warn" className="mt-4" title="Unsaved changes">
          Saving changes the defaults for the next generation. Rosters already generated keep the
          rules they were built with, so regenerate the month to see the effect.
        </Callout>
      )}
    </Card>
  );
}

function ProcessesCard({ data }: { data: ReturnType<typeof useFetch<{ items: ProcessRow[] }>> }) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProcessRow | null>(null);
  const [deleting, setDeleting] = useState<ProcessRow | null>(null);
  const reload = async () => { await data.reload(); };
  const crud = useCrud("processes", "Process", reload);

  const fields: FieldSpec[] = [
    { key: "code", label: "Code", type: "text", required: true, half: true, placeholder: "CS" },
    { key: "name", label: "Name", type: "text", required: true, half: true },
    { key: "defaultMinStaff", label: "Default minimum staff", type: "number", half: true, min: 1, max: 20 },
    {
      key: "requiresDedicatedAgent", label: "Needs undivided attention", type: "checkbox",
      hint: "Someone on a dedicated desk cannot also hold another dedicated desk in an overlapping shift.",
    },
    { key: "description", label: "Description", type: "textarea" },
  ];

  const rows = data.data?.items ?? [];

  return (
    <>
      <Card pad={false}>
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <CardHeader title="Processes" description="The kinds of work brands buy." className="mr-auto" />
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>Add process</Button>
        </div>
        <div className="p-4">
          {data.loading ? (
            <LoadingBlock />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={70}>Code</Th>
                  <Th>Name</Th>
                  <Th align="right" width={70}>Min</Th>
                  <Th width={110}>Dedicated</Th>
                  <Th align="right" width={75}>In use</Th>
                  <Th width={120} />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <Tr key={p.id}>
                    <Td className="nums">{p.code}</Td>
                    <Td className="font-medium text-ink">{p.name}</Td>
                    <Td align="right">{p.defaultMinStaff}</Td>
                    <Td>{p.requiresDedicatedAgent ? "Yes" : "No"}</Td>
                    <Td align="right">{p._count.brandProcesses}</Td>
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
        title="Add process"
        fields={fields}
        initial={{ code: "", name: "", defaultMinStaff: 1, requiresDedicatedAgent: false, description: "" }}
        submitLabel="Create process"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />
      {editing && (
        <CrudModal
          open
          title={`Edit ${editing.name}`}
          fields={fields}
          initial={{
            code: editing.code, name: editing.name, defaultMinStaff: editing.defaultMinStaff,
            requiresDedicatedAgent: editing.requiresDedicatedAgent, description: editing.description ?? "",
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
              Used by {plural(deleting._count.brandProcesses, "brand process")} and recorded as a
              skill for {plural(deleting._count.employeeSkills, "employee")}.
            </p>
          ) : null
        }
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}

function ShiftsCard({ data }: { data: ReturnType<typeof useFetch<{ items: ShiftRow[] }>> }) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ShiftRow | null>(null);
  const [deleting, setDeleting] = useState<ShiftRow | null>(null);
  const reload = async () => { await data.reload(); };
  const crud = useCrud("shifts", "Shift", reload);

  const fields: FieldSpec[] = [
    { key: "code", label: "Code", type: "text", required: true, half: true, placeholder: "GEN" },
    { key: "name", label: "Name", type: "text", required: true, half: true },
    {
      key: "startMinute", label: "Starts at (minutes from midnight)", type: "number", required: true, half: true,
      min: 0, max: 1439, hint: "540 is 09:00.",
    },
    {
      key: "endMinute", label: "Ends at (minutes from midnight)", type: "number", required: true, half: true,
      min: 1, max: 2879, hint: "A value past 1440 crosses midnight; 1560 is 02:00 the next day.",
    },
  ];

  const rows = data.data?.items ?? [];

  return (
    <>
      <Card pad={false}>
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <CardHeader
            title="Shifts"
            description="Working windows. Overlap matters: it decides whether one person can hold two desks."
            className="mr-auto"
          />
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>Add shift</Button>
        </div>
        <div className="p-4">
          {data.loading ? (
            <LoadingBlock />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={80}>Code</Th>
                  <Th>Name</Th>
                  <Th width={150}>Window</Th>
                  <Th align="right" width={90}>In use</Th>
                  <Th width={120} />
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <Tr key={s.id}>
                    <Td className="nums">{s.code}</Td>
                    <Td className="font-medium text-ink">{s.name}</Td>
                    <Td className="nums text-[12px]">
                      {minutesToTime(s.startMinute)} &ndash; {minutesToTime(s.endMinute)}
                      {s.endMinute > 1440 && <span className="text-ink-4"> +1d</span>}
                    </Td>
                    <Td align="right">{s._count.brandProcesses}</Td>
                    <Td>
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" onClick={() => setEditing(s)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(s)}>Delete</Button>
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
        title="Add shift"
        fields={fields}
        initial={{ code: "", name: "", startMinute: 540, endMinute: 1080 }}
        submitLabel="Create shift"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />
      {editing && (
        <CrudModal
          open
          title={`Edit ${editing.name} (${shiftWindow(editing)})`}
          fields={fields}
          initial={{
            code: editing.code, name: editing.name,
            startMinute: editing.startMinute, endMinute: editing.endMinute,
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
              Used by {plural(deleting._count.brandProcesses, "brand process")}.
            </p>
          ) : null
        }
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}
