"use client";

import { useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, Dot, EmptyState, LoadingBlock, Modal,
  PageHeader, Select, StatTile, StatusBadge, Table, Tabs, Td, Th, Tr, toast,
} from "@/components/ui";
import { CrudModal, DeleteModal, useCrud, type FieldSpec } from "@/components/app/crud";
import { api } from "@/lib/api";
import { useAction, useFetch, useMonth } from "@/lib/hooks";
import { formatDate, formatDateLong, monthLabel, plural } from "@/lib/format";
import type { Reference } from "@/lib/types";

/**
 * Leave, comp-offs, unavailability and public holidays.
 *
 * Approving leave is the change most likely to break a roster, so approval is
 * not a quiet status flip: the decision returns the blast radius over the
 * affected dates, measured against the roster currently in force, and says
 * plainly whether the month still works.
 */

interface LeaveRow {
  id: string; employeeId: string; startDate: string; endDate: string;
  type: string; status: string; reason: string | null;
  employee: { id: string; name: string; empCode: string; podId: string; pod: { name: string } };
}
interface HolidayRow { id: string; date: string; name: string; isOptional: boolean; region: string }
interface CompOffRow {
  id: string; employeeId: string; earnedOn: string; expiresOn: string;
  consumedOn: string | null; status: string; reason: string | null;
  employee: { id: string; name: string; empCode: string };
}
interface AvailabilityRow {
  id: string; employeeId: string; date: string; status: string; reason: string | null;
  employee: { id: string; name: string; empCode: string };
}
interface DecisionResult {
  requiresAttention: boolean;
  message: string;
  impacts: {
    month: string; rosterVersion: number; rosterStatus: string; headline: string;
    rosterNeedsRegeneration: boolean;
    summary: { critical: number; degraded: number; absorbed: number; safe: boolean };
    cells: { date: string; brandName: string; processName: string; severity: string; explanation: string }[];
  }[];
}

export default function CalendarPage() {
  const [month] = useMonth();
  const [tab, setTab] = useState("leave");
  const reference = useFetch<Reference>("/reference");

  const leave = useFetch<{ items: LeaveRow[]; total: number }>("/leaves");
  const holidays = useFetch<{ items: HolidayRow[]; total: number }>("/holidays");
  const compOffs = useFetch<{ items: CompOffRow[]; total: number }>("/comp-offs");
  const availability = useFetch<{ items: AvailabilityRow[]; total: number }>("/availability");

  const pending = (leave.data?.items ?? []).filter((l) => l.status === "PENDING");
  const thisMonth = (leave.data?.items ?? []).filter(
    (l) => l.startDate <= `${month}-31` && l.endDate >= `${month}-01`,
  );

  if (reference.loading) return <LoadingBlock label="Loading" />;

  return (
    <>
      <PageHeader
        title="Leave & holidays"
        description="Absence and closures. Approving leave is checked against the roster in force, so you find out immediately if a client would lose cover."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Awaiting decision"
          value={pending.length}
          tone={pending.length ? "warn" : "good"}
          sub="Leave requests needing approval"
          onClick={() => setTab("leave")}
        />
        <StatTile label={`Leave in ${monthLabel(month)}`} value={thisMonth.length} tone="info" sub="Requests overlapping this month" />
        <StatTile
          label="Public holidays"
          value={(holidays.data?.items ?? []).filter((h) => h.date.startsWith(month)).length}
          tone="neutral"
          sub="In the planning month"
          onClick={() => setTab("holidays")}
        />
        <StatTile
          label="Comp-offs available"
          value={(compOffs.data?.items ?? []).filter((c) => c.status === "AVAILABLE").length}
          tone="neutral"
          sub="Earned and not yet taken"
          onClick={() => setTab("compoffs")}
        />
      </div>

      <div className="mt-5">
        <Tabs
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "leave", label: "Leave requests", count: leave.data?.total ?? 0 },
            { key: "holidays", label: "Public holidays", count: holidays.data?.total ?? 0 },
            { key: "compoffs", label: "Comp-offs", count: compOffs.data?.total ?? 0 },
            { key: "availability", label: "Unavailability", count: availability.data?.total ?? 0 },
          ]}
        />
      </div>

      {tab === "leave" && <LeaveTab data={leave} reference={reference.data!} month={month} />}
      {tab === "holidays" && <HolidaysTab data={holidays} month={month} />}
      {tab === "compoffs" && <CompOffsTab data={compOffs} reference={reference.data!} />}
      {tab === "availability" && <AvailabilityTab data={availability} reference={reference.data!} />}
    </>
  );
}

/* ----------------------------------------------------------------- leave */

function LeaveTab({
  data,
  reference,
  month,
}: {
  data: ReturnType<typeof useFetch<{ items: LeaveRow[]; total: number }>>;
  reference: Reference;
  month: string;
}) {
  const [status, setStatus] = useState("all");
  const [creating, setCreating] = useState(false);
  const [deciding, setDeciding] = useState<LeaveRow | null>(null);
  const [deleting, setDeleting] = useState<LeaveRow | null>(null);

  const reload = async () => { await data.reload(); };
  const crud = useCrud("leaves", "Leave request", reload);

  const rows = useMemo(
    () =>
      (data.data?.items ?? [])
        .filter((l) => status === "all" || l.status === status)
        .sort((a, b) => (a.status === "PENDING" ? -1 : b.status === "PENDING" ? 1 : 0) || b.startDate.localeCompare(a.startDate)),
    [data.data, status],
  );

  const fields: FieldSpec[] = [
    {
      key: "employeeId", label: "Employee", type: "select", required: true,
      options: reference.employees.map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })),
    },
    { key: "startDate", label: "From", type: "date", required: true, half: true },
    { key: "endDate", label: "To", type: "date", required: true, half: true },
    {
      key: "type", label: "Type", type: "select", half: true,
      options: [
        { value: "PLANNED", label: "Planned" }, { value: "SICK", label: "Sick" },
        { value: "EMERGENCY", label: "Emergency" }, { value: "COMP_OFF", label: "Comp-off" },
        { value: "UNPAID", label: "Unpaid" },
      ],
    },
    {
      key: "status", label: "Status", type: "select", half: true,
      hint: "Approved leave is a hard constraint - the engine will never roster over it.",
      options: [
        { value: "PENDING", label: "Pending" }, { value: "APPROVED", label: "Approved" },
        { value: "REJECTED", label: "Rejected" }, { value: "CANCELLED", label: "Cancelled" },
      ],
    },
    { key: "reason", label: "Reason", type: "textarea" },
  ];

  return (
    <>
      <Card className="mt-4" pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Select
            value={status}
            onChange={setStatus}
            className="w-[180px]"
            options={[
              { value: "all", label: "Any status" }, { value: "PENDING", label: "Pending" },
              { value: "APPROVED", label: "Approved" }, { value: "REJECTED", label: "Rejected" },
              { value: "CANCELLED", label: "Cancelled" },
            ]}
          />
          <Button className="ml-auto" variant="primary" onClick={() => setCreating(true)}>
            Record leave
          </Button>
        </div>
        <div className="p-4">
          {data.loading ? (
            <LoadingBlock />
          ) : rows.length === 0 ? (
            <EmptyState title="No leave requests match" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={210}>Employee</Th>
                  <Th width={190}>Dates</Th>
                  <Th align="right" width={70}>Days</Th>
                  <Th width={120}>Type</Th>
                  <Th width={110}>Status</Th>
                  <Th>Reason</Th>
                  <Th width={190} />
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  const days =
                    Math.round(
                      (Date.parse(`${l.endDate}T00:00:00Z`) - Date.parse(`${l.startDate}T00:00:00Z`)) /
                        86400000,
                    ) + 1;
                  return (
                    <Tr key={l.id}>
                      <Td>
                        <span className="block font-medium text-ink">{l.employee.name}</span>
                        <span className="block text-[11px] text-ink-4">{l.employee.pod.name}</span>
                      </Td>
                      <Td className="nums text-[12px]">
                        {formatDate(l.startDate)} &ndash; {formatDate(l.endDate)}
                      </Td>
                      <Td align="right">{days}</Td>
                      <Td className="text-[12px]">{l.type.toLowerCase().replace("_", " ")}</Td>
                      <Td><StatusBadge status={l.status} /></Td>
                      <Td className="text-[12px] text-ink-3">{l.reason}</Td>
                      <Td>
                        <div className="flex justify-end gap-1.5">
                          {l.status === "PENDING" && (
                            <Button size="sm" variant="primary" onClick={() => setDeciding(l)}>
                              Decide
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setDeleting(l)}>Delete</Button>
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
        title="Record leave"
        description="Approved leave is treated as a hard constraint: the engine will never roster over it, and will look for backup cover instead."
        fields={fields}
        initial={{
          employeeId: "", startDate: `${month}-01`, endDate: `${month}-01`,
          type: "PLANNED", status: "PENDING", reason: "",
        }}
        submitLabel="Record request"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />

      {deciding && (
        <DecideModal leave={deciding} onClose={() => setDeciding(null)} onDecided={reload} month={month} />
      )}

      <DeleteModal
        open={Boolean(deleting)}
        what={deleting ? `${deleting.employee.name}'s leave (${deleting.startDate} to ${deleting.endDate})` : ""}
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}

function DecideModal({
  leave,
  month,
  onClose,
  onDecided,
}: {
  leave: LeaveRow;
  month: string;
  onClose: () => void;
  onDecided: () => Promise<void>;
}) {
  const [result, setResult] = useState<DecisionResult | null>(null);
  const { busy, run } = useAction();

  const decide = (status: "APPROVED" | "REJECTED") =>
    run(() => api.post<DecisionResult>(`/leaves/${leave.id}/decision`, { status }), {
      onSuccess: async (r) => {
        setResult(r);
        await onDecided();
        toast(r.message, r.requiresAttention ? "warn" : "good");
      },
      onError: (e) => toast(e.message, "bad"),
    });

  return (
    <Modal
      open
      onClose={onClose}
      width={660}
      title={`${leave.employee.name}: ${leave.type.toLowerCase().replace("_", " ")} leave`}
      description={`${formatDateLong(leave.startDate)} to ${formatDateLong(leave.endDate)}`}
      footer={
        result ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="danger" onClick={() => decide("REJECTED")} busy={busy}>Reject</Button>
            <Button variant="primary" onClick={() => decide("APPROVED")} busy={busy}>Approve</Button>
          </>
        )
      }
    >
      {!result ? (
        <div className="grid gap-3">
          {leave.reason && (
            <p className="text-[13px] text-ink-2">
              <span className="font-medium">Reason: </span>
              {leave.reason}
            </p>
          )}
          <Callout tone="neutral">
            Approving makes this a hard constraint. The roster in force will be re-checked
            immediately and you will be shown which client-days, if any, lose their cover.
          </Callout>
        </div>
      ) : (
        <div className="grid gap-3.5">
          <Callout tone={result.requiresAttention ? "bad" : "good"} title={result.message} />
          {result.impacts.map((im) => (
            <div key={im.month}>
              <CardHeader
                title={`${monthLabel(im.month)} - roster v${im.rosterVersion} (${im.rosterStatus.toLowerCase()})`}
                description={im.headline}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge tone={im.summary.critical ? "bad" : "neutral"}>
                  <Dot tone={im.summary.critical ? "bad" : "neutral"} />
                  {im.summary.critical} with no cover
                </Badge>
                <Badge tone={im.summary.degraded ? "warn" : "neutral"}>
                  {im.summary.degraded} needing a backup
                </Badge>
                <Badge tone="good">{im.summary.absorbed} absorbed</Badge>
              </div>
              {im.cells.length > 0 && (
                <ul className="mt-2.5 space-y-1.5">
                  {im.cells.slice(0, 8).map((c, i) => (
                    <li key={i} className="rounded-md border px-3 py-2 text-[12px] leading-relaxed text-ink-2">
                      <span className="font-medium text-ink">
                        {c.brandName} / {c.processName}
                      </span>{" "}
                      &middot; {formatDate(c.date)}
                      <span className="mt-0.5 block">{c.explanation}</span>
                    </li>
                  ))}
                </ul>
              )}
              {im.rosterNeedsRegeneration && (
                <Callout tone="warn" className="mt-2.5" title="The roster on file no longer reflects this approval">
                  Regenerate the month so the engine can look for backup cover, then re-publish.
                </Callout>
              )}
            </div>
          ))}
          {result.impacts.length === 0 && (
            <p className="text-[13px] text-ink-3">
              No roster exists for these dates yet, so there is nothing to re-check. Whatever is
              generated next will take this leave into account.
            </p>
          )}
          <p className="text-[12px] text-ink-3">Planning month is {monthLabel(month)}.</p>
        </div>
      )}
    </Modal>
  );
}

/* -------------------------------------------------------------- holidays */

function HolidaysTab({
  data,
  month,
}: {
  data: ReturnType<typeof useFetch<{ items: HolidayRow[]; total: number }>>;
  month: string;
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<HolidayRow | null>(null);
  const [deleting, setDeleting] = useState<HolidayRow | null>(null);
  const reload = async () => { await data.reload(); };
  const crud = useCrud("holidays", "Public holiday", reload);

  const fields: FieldSpec[] = [
    { key: "date", label: "Date", type: "date", required: true, half: true },
    { key: "name", label: "Holiday name", type: "text", required: true, half: true },
    { key: "region", label: "Region", type: "text", half: true, placeholder: "IN" },
    {
      key: "isOptional", label: "Optional / restricted holiday", type: "checkbox",
      hint: "An optional holiday does not close any brand calendar. It is recorded for reference only.",
    },
  ];

  const rows = (data.data?.items ?? []);

  return (
    <>
      <Card className="mt-4" pad={false}>
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <p className="text-[12px] text-ink-3">
            A holiday closes a brand process only if its calendar observes holidays.
          </p>
          <Button className="ml-auto" variant="primary" onClick={() => setCreating(true)}>
            Add holiday
          </Button>
        </div>
        <div className="p-4">
          {rows.length === 0 ? (
            <EmptyState title="No public holidays recorded" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={160}>Date</Th>
                  <Th>Holiday</Th>
                  <Th width={110}>Region</Th>
                  <Th width={210}>Effect on calendars</Th>
                  <Th width={130} />
                </tr>
              </thead>
              <tbody>
                {rows.map((h) => (
                  <Tr key={h.id} className={h.date.startsWith(month) ? "bg-accent-soft/40" : undefined}>
                    <Td className="nums">{formatDateLong(h.date)}</Td>
                    <Td className="font-medium text-ink">{h.name}</Td>
                    <Td>{h.region}</Td>
                    <Td>
                      {h.isOptional ? (
                        <Badge tone="neutral">Optional - nothing closes</Badge>
                      ) : (
                        <Badge tone="info">Closes holiday-observing calendars</Badge>
                      )}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" onClick={() => setEditing(h)}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(h)}>Delete</Button>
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
        title="Add public holiday"
        fields={fields}
        initial={{ date: `${month}-01`, name: "", region: "IN", isOptional: false }}
        submitLabel="Add holiday"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />
      {editing && (
        <CrudModal
          open
          title={`Edit ${editing.name}`}
          fields={fields}
          initial={{ date: editing.date, name: editing.name, region: editing.region, isOptional: editing.isOptional }}
          onClose={() => setEditing(null)}
          onSubmit={async (v) => { await crud.update(editing.id, v); setEditing(null); }}
        />
      )}
      <DeleteModal
        open={Boolean(deleting)}
        what={deleting?.name ?? ""}
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}

/* ------------------------------------------------------------- comp-offs */

function CompOffsTab({
  data,
  reference,
}: {
  data: ReturnType<typeof useFetch<{ items: CompOffRow[]; total: number }>>;
  reference: Reference;
}) {
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<CompOffRow | null>(null);
  const reload = async () => { await data.reload(); };
  const crud = useCrud("comp-offs", "Comp-off", reload);

  const fields: FieldSpec[] = [
    {
      key: "employeeId", label: "Employee", type: "select", required: true,
      options: reference.employees.map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })),
    },
    { key: "earnedOn", label: "Earned on", type: "date", required: true, half: true },
    { key: "expiresOn", label: "Expires on", type: "date", required: true, half: true },
    {
      key: "consumedOn", label: "Taken on", type: "date", half: true,
      hint: "A consumed comp-off is a hard block on that date, like approved leave.",
    },
    {
      key: "status", label: "Status", type: "select", half: true,
      options: [
        { value: "AVAILABLE", label: "Available" }, { value: "CONSUMED", label: "Consumed" },
        { value: "EXPIRED", label: "Expired" },
      ],
    },
    { key: "reason", label: "Reason", type: "textarea" },
  ];

  const rows = data.data?.items ?? [];

  return (
    <>
      <Card className="mt-4" pad={false}>
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <p className="text-[12px] text-ink-3">
            Comp-offs earned for working a closure. Once taken, the date is blocked like approved leave.
          </p>
          <Button className="ml-auto" variant="primary" onClick={() => setCreating(true)}>Add comp-off</Button>
        </div>
        <div className="p-4">
          {rows.length === 0 ? (
            <EmptyState title="No comp-offs recorded" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={220}>Employee</Th>
                  <Th width={130}>Earned</Th>
                  <Th width={130}>Expires</Th>
                  <Th width={130}>Taken</Th>
                  <Th width={120}>Status</Th>
                  <Th>Reason</Th>
                  <Th width={100} />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <Tr key={c.id}>
                    <Td className="text-ink">{c.employee.name}</Td>
                    <Td className="nums text-[12px]">{formatDate(c.earnedOn)}</Td>
                    <Td className="nums text-[12px]">{formatDate(c.expiresOn)}</Td>
                    <Td className="nums text-[12px]">{c.consumedOn ? formatDate(c.consumedOn) : "-"}</Td>
                    <Td><StatusBadge status={c.status} /></Td>
                    <Td className="text-[12px] text-ink-3">{c.reason}</Td>
                    <Td>
                      <div className="flex justify-end">
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(c)}>Delete</Button>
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
        title="Add comp-off"
        fields={fields}
        initial={{
          employeeId: "", earnedOn: new Date().toISOString().slice(0, 10),
          expiresOn: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
          consumedOn: "", status: "AVAILABLE", reason: "",
        }}
        submitLabel="Add comp-off"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />
      <DeleteModal
        open={Boolean(deleting)}
        what={deleting ? `${deleting.employee.name}'s comp-off` : ""}
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}

/* --------------------------------------------------------- unavailability */

function AvailabilityTab({
  data,
  reference,
}: {
  data: ReturnType<typeof useFetch<{ items: AvailabilityRow[]; total: number }>>;
  reference: Reference;
}) {
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<AvailabilityRow | null>(null);
  const reload = async () => { await data.reload(); };
  const crud = useCrud("availability", "Availability exception", reload);

  const fields: FieldSpec[] = [
    {
      key: "employeeId", label: "Employee", type: "select", required: true,
      options: reference.employees.map((e) => ({ value: e.id, label: `${e.name} (${e.empCode})` })),
    },
    { key: "date", label: "Date", type: "date", required: true, half: true },
    {
      key: "status", label: "Exception", type: "select", required: true, half: true,
      hint: "An override lifts a contractual weekly off for one day. It never overrides approved leave.",
      options: [
        { value: "UNAVAILABLE", label: "Unavailable this day" },
        { value: "AVAILABLE_OVERRIDE", label: "Available despite their fixed off day" },
      ],
    },
    { key: "reason", label: "Reason", type: "textarea" },
  ];

  const rows = data.data?.items ?? [];

  return (
    <>
      <Card className="mt-4" pad={false}>
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <p className="text-[12px] text-ink-3">
            One-off exceptions to somebody&rsquo;s normal availability, for cases that are not leave.
          </p>
          <Button className="ml-auto" variant="primary" onClick={() => setCreating(true)}>Add exception</Button>
        </div>
        <div className="p-4">
          {rows.length === 0 ? (
            <EmptyState title="No availability exceptions recorded" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th width={230}>Employee</Th>
                  <Th width={170}>Date</Th>
                  <Th width={250}>Exception</Th>
                  <Th>Reason</Th>
                  <Th width={100} />
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <Tr key={a.id}>
                    <Td className="text-ink">{a.employee.name}</Td>
                    <Td className="nums text-[12px]">{formatDateLong(a.date)}</Td>
                    <Td>
                      <Badge tone={a.status === "UNAVAILABLE" ? "bad" : "good"}>
                        {a.status === "UNAVAILABLE" ? "Unavailable" : "Available override"}
                      </Badge>
                    </Td>
                    <Td className="text-[12px] text-ink-3">{a.reason}</Td>
                    <Td>
                      <div className="flex justify-end">
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(a)}>Delete</Button>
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
        title="Add availability exception"
        fields={fields}
        initial={{
          employeeId: "", date: new Date().toISOString().slice(0, 10),
          status: "UNAVAILABLE", reason: "",
        }}
        submitLabel="Add exception"
        onClose={() => setCreating(false)}
        onSubmit={async (v) => { await crud.create(v); setCreating(false); }}
      />
      <DeleteModal
        open={Boolean(deleting)}
        what={deleting ? `${deleting.employee.name} on ${deleting.date}` : ""}
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await crud.remove(deleting!.id); setDeleting(null); }}
      />
    </>
  );
}
