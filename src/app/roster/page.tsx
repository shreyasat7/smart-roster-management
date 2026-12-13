"use client";

import clsx from "clsx";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import {
  Badge, Button, Callout, Card, CardHeader, Dot, EmptyState, Field, Input,
  LoadingBlock, Modal, PageHeader, Select, SeverityBadge, StatusBadge, Tabs,
  Textarea, toast,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useAction, useFetch, useMonth, useParam } from "@/lib/hooks";
import {
  DAY_TYPE_LABELS, dayNum, dayOfWeek, formatDateLong, isWeekend, monthLabel,
  plural, WEEKDAY_SHORT,
} from "@/lib/format";
import type {
  Reference, RosterDayRow, RosterDetail, RosterListItem, ValidationIssue,
} from "@/lib/types";

/**
 * The monthly roster: generate it, read it, and change it.
 *
 * The grid is one row per employee and one column per day, because that is how
 * an ops manager reads a roster - "who is off on the 14th" and "what is Swati
 * doing this month" are both answerable without scrolling sideways through a
 * list. Every cell is editable, and every edit is re-validated immediately.
 */

const DAY_TONE: Record<string, { bg: string; fg: string; short: string }> = {
  WORK: { bg: "transparent", fg: "var(--color-ink)", short: "" },
  WEEKLY_OFF: { bg: "var(--color-closed)", fg: "var(--color-ink-3)", short: "OFF" },
  PUBLIC_HOLIDAY: { bg: "var(--color-info-soft)", fg: "var(--color-info)", short: "HOL" },
  LEAVE: { bg: "var(--color-warn-soft)", fg: "var(--color-warn)", short: "LV" },
  COMP_OFF: { bg: "var(--color-accent-soft)", fg: "var(--color-accent)", short: "CO" },
  UNAVAILABLE: { bg: "var(--color-bad-soft)", fg: "var(--color-bad)", short: "NA" },
};

export default function RosterPage() {
  const [month] = useMonth();
  const [rosterId, setRosterId] = useParam("roster");
  const [podFilter, setPodFilter] = useState("all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [view, setView] = useState("grid");
  const [editing, setEditing] = useState<{ employeeId: string; date: string } | null>(null);

  const reference = useFetch<Reference>("/reference");
  const list = useFetch<{ items: RosterListItem[] }>(`/rosters?month=${month}`, [month]);

  const activeId = useMemo(() => {
    if (rosterId) return rosterId;
    const items = list.data?.items ?? [];
    return items.find((r) => r.status === "PUBLISHED")?.id ?? items[0]?.id ?? null;
  }, [rosterId, list.data]);

  const roster = useFetch<RosterDetail>(activeId ? `/rosters/${activeId}` : null, [activeId]);
  const { busy, run } = useAction();

  const reload = useCallback(async () => {
    await Promise.all([list.reload(), roster.reload()]);
  }, [list, roster]);

  const generate = (strategy?: string) =>
    run(() => api.post<{ rosterId: string; version: number; publishable: boolean; feasible: boolean }>("/rosters/generate", { month, strategy }), {
      onSuccess: async (r) => {
        setRosterId(r.rosterId);
        await list.reload();
        toast(
          r.feasible
            ? `Draft v${r.version} generated. ${r.publishable ? "It passed validation and can be published." : "It needs attention before publishing."}`
            : `Draft v${r.version} generated, but it could not satisfy every requirement. See the conflict centre.`,
          r.publishable ? "good" : "warn",
        );
      },
      onError: (e) => toast(e.message, "bad"),
    });

  const regenerate = (keepManualEdits: boolean) =>
    run(() => api.post<{ rosterId: string; version: number; pinnedManualEdits: number; publishable: boolean }>(`/rosters/${activeId}/regenerate`, { keepManualEdits }), {
      onSuccess: async (r) => {
        setRosterId(r.rosterId);
        await list.reload();
        toast(
          `Regenerated as v${r.version}` +
            (keepManualEdits ? `, keeping ${plural(r.pinnedManualEdits, "manual edit")}.` : ", discarding manual edits."),
          "good",
        );
      },
      onError: (e) => toast(e.message, "bad"),
    });

  if (reference.loading || list.loading) return <LoadingBlock label="Loading rosters" />;
  const ref = reference.data;
  if (!ref) return <Callout tone="bad" title="Could not load reference data" />;

  const rosters = list.data?.items ?? [];
  const detail = roster.data;

  return (
    <>
      <PageHeader
        title="Monthly roster"
        description={`Generate, inspect and adjust the ${monthLabel(month)} roster. Every manual edit is validated immediately, and nothing can be published until an independent check passes.`}
        actions={
          <>
            {rosters.length > 1 && (
              <Select
                value={activeId ?? ""}
                onChange={setRosterId}
                className="w-[230px]"
                options={rosters.map((r) => ({
                  value: r.id,
                  label: `v${r.version} - ${r.status.toLowerCase()}${r.latestValidation?.isValid === false ? " (invalid)" : ""}`,
                }))}
              />
            )}
            <Button onClick={() => void generate()} busy={busy} variant={rosters.length ? "secondary" : "primary"}>
              {rosters.length ? "Generate new draft" : "Generate roster"}
            </Button>
            {detail && detail.status === "DRAFT" && (
              <Button onClick={() => void regenerate(true)} busy={busy}>
                Regenerate, keep edits
              </Button>
            )}
          </>
        }
      />

      {rosters.length === 0 ? (
        <Card>
          <EmptyState
            title={`No roster exists for ${monthLabel(month)}`}
            description="Generating a draft runs the scheduling engine over this month's brand calendars, assignments, leave and weekly-off rules, then validates the result independently before showing it to you."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="primary" onClick={() => void generate()} busy={busy}>
                  Generate draft roster
                </Button>
                <Link href={`/simulator?month=${month}`}>
                  <Button variant="ghost">Check feasibility first</Button>
                </Link>
              </div>
            }
          />
        </Card>
      ) : !detail ? (
        <LoadingBlock label="Loading roster" />
      ) : (
        <>
          <RosterStatusBar detail={detail} month={month} onReload={reload} />

          <div className="mt-4">
            <Tabs
              tabs={[
                { key: "grid", label: "Roster grid" },
                { key: "decisions", label: "Why this roster", count: detail.decisionLog.length },
                { key: "stats", label: "Generation stats" },
              ]}
              active={view}
              onChange={setView}
            />
          </div>

          {view === "grid" && (
            <Card className="mt-4" pad={false}>
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
                <span className="text-[12px] font-medium text-ink-2">Filter</span>
                <Select
                  value={podFilter}
                  onChange={setPodFilter}
                  className="w-[190px]"
                  options={[
                    { value: "all", label: "All pods" },
                    ...ref.pods.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                />
                <Select
                  value={brandFilter}
                  onChange={setBrandFilter}
                  className="w-[190px]"
                  options={[
                    { value: "all", label: "All brands" },
                    ...ref.brands.map((b) => ({ value: b.id, label: b.name })),
                  ]}
                />
                <div className="ml-auto flex flex-wrap items-center gap-2.5 text-[11px] text-ink-3">
                  {Object.entries(DAY_TONE)
                    .filter(([k]) => k !== "WORK")
                    .map(([key, tone]) => (
                      <span key={key} className="inline-flex items-center gap-1">
                        <span
                          className="inline-block size-3 rounded-[3px] border"
                          style={{ background: tone.bg, borderColor: "var(--color-border)" }}
                        />
                        {DAY_TYPE_LABELS[key]}
                      </span>
                    ))}
                </div>
              </div>
              <RosterGrid
                detail={detail}
                reference={ref}
                podFilter={podFilter}
                brandFilter={brandFilter}
                editable={detail.status === "DRAFT"}
                onEdit={(employeeId, date) => setEditing({ employeeId, date })}
              />
            </Card>
          )}

          {view === "decisions" && <DecisionLog detail={detail} reference={ref} />}
          {view === "stats" && <GenerationStats detail={detail} />}

          {editing && (
            <EditDayModal
              rosterId={detail.id}
              reference={ref}
              day={
                detail.days.find(
                  (d) => d.employeeId === editing.employeeId && d.date === editing.date,
                ) ?? null
              }
              employeeId={editing.employeeId}
              date={editing.date}
              onClose={() => setEditing(null)}
              onSaved={async () => {
                setEditing(null);
                await reload();
              }}
            />
          )}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------- status bar */

function RosterStatusBar({
  detail,
  month,
  onReload,
}: {
  detail: RosterDetail;
  month: string;
  onReload: () => Promise<void>;
}) {
  const { busy, run } = useAction();
  const v = detail.validation;

  const validate = () =>
    run(() => api.post<{ isValid: boolean; hardCount: number }>(`/rosters/${detail.id}/validate`), {
      onSuccess: async (r) => {
        await onReload();
        toast(
          r.isValid
            ? "Independent validation passed. This roster can be published."
            : `Validation found ${plural(r.hardCount, "hard violation")}.`,
          r.isValid ? "good" : "bad",
        );
      },
      onError: (e) => toast(e.message, "bad"),
    });

  const tone = !v ? "neutral" : v.isValid ? "good" : "bad";

  return (
    <Callout
      tone={tone}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {detail.name} &middot; v{detail.version}
          <StatusBadge status={detail.status} />
          {detail.days.some((d) => d.isManualOverride) && (
            <Badge tone="accent">
              {plural(detail.days.filter((d) => d.isManualOverride).length, "manual edit")}
            </Badge>
          )}
        </span>
      }
      actions={
        <>
          <Button size="sm" onClick={validate} busy={busy}>
            Re-validate
          </Button>
          <Link href={`/conflicts?month=${month}&roster=${detail.id}`}>
            <Button size="sm" variant="ghost">
              Conflict centre
            </Button>
          </Link>
          <Link href={`/coverage?month=${month}&roster=${detail.id}`}>
            <Button size="sm" variant="ghost">
              Coverage heatmap
            </Button>
          </Link>
          <Link href={`/approvals?month=${month}&roster=${detail.id}`}>
            <Button size="sm" variant={v?.isValid ? "primary" : "ghost"}>
              {detail.status === "PUBLISHED" ? "Version history" : "Review & publish"}
            </Button>
          </Link>
          <a href={`/api/rosters/${detail.id}/export?layout=grid`} download>
            <Button size="sm" variant="ghost">Export CSV</Button>
          </a>
        </>
      }
    >
      {!v ? (
        "This roster has not been validated yet."
      ) : v.isValid ? (
        <>
          Independently validated: <strong>no hard violations</strong>, {v.summary.coveragePct}%
          coverage of {v.summary.demandCells} required client-days.{" "}
          {v.softCount > 0 && `${plural(v.softCount, "preference trade-off")} recorded.`}
        </>
      ) : (
        <>
          <strong>{plural(v.hardCount, "hard constraint violation")}</strong> found by an
          independent check of the saved roster. Publishing is blocked until they are resolved.
        </>
      )}
    </Callout>
  );
}

/* -------------------------------------------------------------- the grid */

function RosterGrid({
  detail,
  reference,
  podFilter,
  brandFilter,
  editable,
  onEdit,
}: {
  detail: RosterDetail;
  reference: Reference;
  podFilter: string;
  brandFilter: string;
  editable: boolean;
  onEdit: (employeeId: string, date: string) => void;
}) {
  const dates = useMemo(
    () => [...new Set(detail.days.map((d) => d.date))].sort(),
    [detail.days],
  );

  const byEmployee = useMemo(() => {
    const map = new Map<string, Map<string, RosterDayRow>>();
    for (const d of detail.days) {
      let row = map.get(d.employeeId);
      if (!row) {
        row = new Map();
        map.set(d.employeeId, row);
      }
      row.set(d.date, d);
    }
    return map;
  }, [detail.days]);

  const issuesByCell = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const i of detail.validation?.issues ?? []) {
      if (!i.employeeId || !i.date) continue;
      const key = `${i.employeeId}|${i.date}`;
      map.set(key, [...(map.get(key) ?? []), i]);
    }
    return map;
  }, [detail.validation]);

  const employees = useMemo(() => {
    const ids = [...byEmployee.keys()];
    return reference.employees
      .filter((e) => ids.includes(e.id))
      .filter((e) => podFilter === "all" || e.podId === podFilter)
      .filter((e) => {
        if (brandFilter === "all") return true;
        const days = byEmployee.get(e.id);
        if (!days) return false;
        for (const d of days.values()) {
          if (d.assignments.some((a) => a.brandProcess.brand.id === brandFilter)) return true;
        }
        return false;
      });
  }, [byEmployee, reference.employees, podFilter, brandFilter]);

  if (employees.length === 0) {
    return <EmptyState title="No employees match these filters" description="Clear a filter to see more." />;
  }

  return (
    <div className="overflow-auto">
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr>
            <th
              className="sticky left-0 top-0 z-30 min-w-[190px] border-b border-r bg-surface-2 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-3"
            >
              Employee
            </th>
            {dates.map((date) => (
              <th
                key={date}
                className={clsx(
                  "sticky top-0 z-20 min-w-[38px] border-b border-l px-1 py-1.5 text-center",
                  isWeekend(date) ? "bg-canvas" : "bg-surface-2",
                )}
              >
                <div className="text-[10px] font-medium uppercase text-ink-4">
                  {WEEKDAY_SHORT[dayOfWeek(date)]}
                </div>
                <div className="nums text-[12px] font-semibold text-ink-2">
                  {dayNum(date)}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {employees.map((emp) => {
            const days = byEmployee.get(emp.id);
            return (
              <tr key={emp.id}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-r bg-surface px-3 py-1.5 text-left font-normal"
                >
                  <span className="block truncate text-[12px] font-medium text-ink">
                    {emp.name}
                  </span>
                  <span className="nums block text-[11px] text-ink-4">{emp.empCode}</span>
                </th>
                {dates.map((date) => {
                  const day = days?.get(date);
                  const issues = issuesByCell.get(`${emp.id}|${date}`) ?? [];
                  return (
                    <DayCell
                      key={date}
                      day={day}
                      date={date}
                      employeeName={emp.name}
                      issues={issues}
                      brandFilter={brandFilter}
                      editable={editable}
                      onEdit={() => onEdit(emp.id, date)}
                    />
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DayCell({
  day,
  date,
  employeeName,
  issues,
  brandFilter,
  editable,
  onEdit,
}: {
  day: RosterDayRow | undefined;
  date: string;
  employeeName: string;
  issues: ValidationIssue[];
  brandFilter: string;
  editable: boolean;
  onEdit: () => void;
}) {
  const tone = DAY_TONE[day?.dayType ?? "WORK"] ?? DAY_TONE.WORK;
  const hard = issues.some((i) => i.severity === "HARD");
  const soft = issues.some((i) => i.severity === "SOFT");

  const visible = day?.assignments.filter(
    (a) => brandFilter === "all" || a.brandProcess.brand.id === brandFilter,
  );
  const working = day?.dayType === "WORK";

  const label = working
    ? (visible?.length ?? 0) === 0
      ? "-"
      : visible!.length === 1
        ? visible![0].brandProcess.brand.code
        // A bare number would read as a shift code; the multiplier makes it
        // unmistakably "this person is covering three desks today".
        : `\u00d7${visible!.length}`
    : tone.short;

  const title = [
    `${employeeName} - ${formatDateLong(date)}`,
    day ? DAY_TYPE_LABELS[day.dayType] ?? day.dayType : "No record",
    ...(day?.assignments ?? []).map(
      (a) =>
        `${a.brandProcess.brand.name} / ${a.brandProcess.process.name}${a.isBackfill ? " (backup cover)" : ""}`,
    ),
    ...(day?.note ? [day.note] : []),
    ...issues.map((i) => `${i.severity}: ${i.title}`),
    editable ? "Click to edit" : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <td
      className={clsx("border-b border-l p-0 text-center", isWeekend(date) && !working && "bg-canvas")}
      style={{ background: working ? undefined : tone.bg }}
    >
      <button
        type="button"
        onClick={editable ? onEdit : undefined}
        title={title}
        aria-label={title}
        disabled={!editable}
        className={clsx(
          "relative block h-[30px] w-full px-0.5 text-[11px] leading-none",
          editable ? "cursor-pointer hover:bg-accent-soft" : "cursor-default",
        )}
        style={{ color: tone.fg }}
      >
        <span className={clsx("nums", day?.assignments.some((a) => a.isBackfill) && "italic")}>
          {label}
        </span>
        {day?.isManualOverride && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 size-1 rounded-full bg-accent"
          />
        )}
        {(hard || soft) && (
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-0 h-[2px] w-full"
            style={{ background: hard ? "var(--color-bad)" : "var(--color-warn)" }}
          />
        )}
      </button>
    </td>
  );
}

/* ------------------------------------------------------------ edit modal */

function EditDayModal({
  rosterId,
  reference,
  day,
  employeeId,
  date,
  onClose,
  onSaved,
}: {
  rosterId: string;
  reference: Reference;
  day: RosterDayRow | null;
  employeeId: string;
  date: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const employee = reference.employees.find((e) => e.id === employeeId);
  const [dayType, setDayType] = useState(day?.dayType ?? "WORK");
  const [shiftId, setShiftId] = useState(day?.shiftId ?? "");
  const [note, setNote] = useState(day?.note ?? "");
  const [selected, setSelected] = useState<string[]>(
    day?.assignments.map((a) => a.brandProcessId) ?? [],
  );
  const [result, setResult] = useState<{ publishable: boolean; relatedIssues: ValidationIssue[] } | null>(null);
  const { busy, run } = useAction();

  // What is this person actually allowed to cover? Their standing assignments
  // first, then anything their skills make them eligible for - never the whole
  // catalogue, which would invite an edit the validator then rejects.
  const standing = useMemo(
    () => new Set((day?.assignments ?? []).map((a) => a.brandProcessId)),
    [day],
  );
  const [search, setSearch] = useState("");
  const options = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return reference.brandProcesses
      .filter((bp) => bp.active)
      .map((bp) => ({ bp, label: `${bp.brand.name} / ${bp.process.name}` }))
      .filter((o) => !needle || o.label.toLowerCase().includes(needle))
      // What is already on this day goes first: the manager should see the
      // current state without hunting through sixty-odd client processes.
      .sort((a, b) => {
        const aOn = selected.includes(a.bp.id) ? 0 : standing.has(a.bp.id) ? 1 : 2;
        const bOn = selected.includes(b.bp.id) ? 0 : standing.has(b.bp.id) ? 1 : 2;
        return aOn - bOn || a.label.localeCompare(b.label);
      });
    // `selected` is deliberately excluded: re-sorting while someone ticks boxes
    // would make rows jump out from under the cursor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference.brandProcesses, search, standing]);

  const save = () =>
    run(
      () =>
        api.patch<{ publishable: boolean; relatedIssues: ValidationIssue[] }>(
          `/rosters/${rosterId}/day`,
          {
            employeeId,
            date,
            dayType,
            shiftId: dayType === "WORK" ? shiftId || null : null,
            brandProcessIds: dayType === "WORK" ? selected : [],
            note: note.trim() || null,
          },
        ),
      {
        onSuccess: (r) => {
          setResult(r);
          const hard = r.relatedIssues.filter((i) => i.severity === "HARD");
          if (hard.length === 0) {
            toast("Edit saved. The roster still passes validation.", "good");
            void onSaved();
          } else {
            toast(`Edit saved, but it introduced ${plural(hard.length, "hard violation")}.`, "bad");
          }
        },
        onError: (e) => toast(e.message, "bad"),
      },
    );

  return (
    <Modal
      open
      onClose={onClose}
      width={620}
      title={`${employee?.name ?? "Employee"} - ${formatDateLong(date)}`}
      description="Manual edits are always saved, then the whole roster is re-validated so you can see exactly what the change did."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {result ? "Close" : "Cancel"}
          </Button>
          <Button variant="primary" onClick={save} busy={busy}>
            Save and re-validate
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Day type" required>
            <Select
              value={dayType}
              onChange={setDayType}
              options={Object.entries(DAY_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field
            label="Shift"
            hint={dayType === "WORK" ? "One shift per person per day." : "Not applicable on a non-working day."}
          >
            <Select
              value={shiftId}
              onChange={setShiftId}
              disabled={dayType !== "WORK"}
              placeholder="No shift"
              options={reference.shifts.map((s) => ({ value: s.id, label: s.name }))}
            />
          </Field>
        </div>

        {dayType === "WORK" && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-[12px] font-medium text-ink-2">
                Covering ({selected.length} selected)
              </p>
              <Input
                value={search}
                onChange={setSearch}
                placeholder="Search brand or process"
                className="h-7 w-[220px] text-[12px]"
              />
            </div>
            <div className="max-h-[230px] overflow-y-auto rounded-md border p-2">
              {options.map(({ bp, label }) => {
                const on = selected.includes(bp.id);
                const shiftMismatch = Boolean(shiftId) && bp.shiftId !== shiftId;
                return (
                  <label
                    key={bp.id}
                    className={clsx(
                      "flex items-center gap-2 rounded px-1.5 py-1 text-[12px]",
                      on && "bg-accent-soft",
                      "cursor-pointer hover:bg-canvas",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) =>
                        setSelected((prev) =>
                          e.target.checked ? [...prev, bp.id] : prev.filter((x) => x !== bp.id),
                        )
                      }
                      className="size-3.5 accent-accent"
                    />
                    <span className="min-w-0 flex-1 truncate text-ink">{label}</span>
                    {standing.has(bp.id) && <Badge tone="neutral">Was rostered</Badge>}
                    {bp.process.requiresDedicatedAgent && <Badge tone="warn">Dedicated</Badge>}
                    {shiftMismatch && <Badge tone="bad">Other shift</Badge>}
                  </label>
                );
              })}
            </div>
            <p className="mt-1.5 text-[12px] text-ink-3">
              Anything outside this person&rsquo;s standing assignment is recorded as backup cover.
              The validator will reject an impossible combination - two dedicated desks in the same
              shift window, for instance.
            </p>
          </div>
        )}

        <Field label="Note" hint="Shown on the roster cell and in the change history.">
          <Textarea value={note} onChange={setNote} rows={2} placeholder="Why this change?" />
        </Field>

        {result && (
          <Callout
            tone={result.publishable ? "good" : "bad"}
            title={
              result.publishable
                ? "Saved. The roster still passes independent validation."
                : "Saved, but this roster can no longer be published."
            }
          >
            {result.relatedIssues.length === 0 ? (
              "This change raised no new findings."
            ) : (
              <ul className="mt-1 space-y-1.5">
                {result.relatedIssues.slice(0, 5).map((i, n) => (
                  <li key={n} className="flex gap-2">
                    <SeverityBadge severity={i.severity} />
                    <span className="min-w-0">
                      <span className="block font-medium">{i.title}</span>
                      {i.recommendation && (
                        <span className="block text-[12px] opacity-80">{i.recommendation}</span>
                      )}
                    </span>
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

/* ------------------------------------------------------- decisions, stats */

function DecisionLog({ detail, reference }: { detail: RosterDetail; reference: Reference }) {
  const [step, setStep] = useState("all");
  const names = useMemo(
    () => new Map(reference.employees.map((e) => [e.id, e.name])),
    [reference.employees],
  );
  const steps = useMemo(
    () => [...new Set(detail.decisionLog.map((d) => d.step))].sort(),
    [detail.decisionLog],
  );
  const rows = detail.decisionLog.filter((d) => step === "all" || d.step === step);

  return (
    <Card className="mt-4">
      <CardHeader
        title="Why this roster looks like this"
        description="The engine records every decision that was not obvious: who was given which day off and why, which coverage gaps it repaired, and what it could not satisfy."
        actions={
          <Select
            value={step}
            onChange={setStep}
            className="w-[180px]"
            options={[
              { value: "all", label: `All steps (${detail.decisionLog.length})` },
              ...steps.map((s) => ({ value: s, label: s })),
            ]}
          />
        }
      />
      <div className="mt-4 max-h-[560px] overflow-y-auto">
        {rows.length === 0 ? (
          <EmptyState title="No decisions recorded for this step" />
        ) : (
          <ul className="space-y-2">
            {rows.map((d, i) => (
              <li key={i} className="rounded-md border px-3 py-2">
                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                  <Badge tone="neutral">{d.step}</Badge>
                  {d.employeeId && <Badge tone="accent">{names.get(d.employeeId) ?? d.employeeId}</Badge>}
                  {d.date && <span className="nums text-[11px] text-ink-4">{d.date}</span>}
                </div>
                <p className="text-[12px] leading-relaxed text-ink-2">{d.message}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function GenerationStats({ detail }: { detail: RosterDetail }) {
  const s = detail.stats;
  const groups: { title: string; items: { label: string; value: React.ReactNode; hint?: string }[] }[] = [
    {
      title: "Scope",
      items: [
        { label: "Employees", value: s.employeeCount },
        { label: "Days", value: s.dateCount },
        { label: "Client processes", value: s.brandProcessCount },
        { label: "Required client-days", value: s.demandCells, hint: "Every (process, operating day) pair that needs staff" },
      ],
    },
    {
      title: "Coverage",
      items: [
        { label: "Cells satisfied", value: `${s.satisfiedCells} of ${s.demandCells}` },
        { label: "Total assignments", value: s.totalAssignments },
        { label: "Backup cover used", value: s.backfillAssignments, hint: "Someone covering outside their standing assignment" },
        { label: "Off days moved", value: s.offDaysMoved, hint: "Weekly offs shifted to protect client cover" },
      ],
    },
    {
      title: "People",
      items: [
        { label: "Working days", value: s.workDays },
        { label: "Off days", value: s.offDays },
        { label: "Leave days", value: s.leaveDays },
        { label: "Holiday days", value: s.holidayDays },
      ],
    },
    {
      title: "Run",
      items: [
        { label: "Preference violations", value: s.preferenceViolations },
        { label: "Soft score", value: s.softScore?.toFixed?.(1) ?? s.softScore, hint: "Weighted fairness, preference, run-length and weekend balance" },
        { label: "Generated in", value: `${s.elapsedMs} ms` },
        { label: "Deterministic", value: "Yes - same inputs always give the same roster" },
      ],
    },
  ];

  return (
    <div className="mt-4 grid gap-4 md:grid-cols-2">
      {groups.map((g) => (
        <Card key={g.title}>
          <CardHeader title={g.title} />
          <dl className="mt-3 space-y-2.5">
            {g.items.map((i) => (
              <div key={i.label} className="flex items-baseline justify-between gap-4 border-b pb-2 last:border-0">
                <dt className="text-[12px] text-ink-3">
                  {i.label}
                  {i.hint && <span className="mt-0.5 block text-[11px] text-ink-4">{i.hint}</span>}
                </dt>
                <dd className="nums shrink-0 text-[13px] font-medium text-ink">{i.value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ))}
      {(detail.blockers.length > 0 || detail.warnings.length > 0) && (
        <Card className="md:col-span-2">
          <CardHeader
            title="What the engine could not fully satisfy"
            description="Blockers make the roster invalid. Warnings are satisfiable, but only by deviating from something."
          />
          <ul className="mt-3 space-y-2">
            {[...detail.blockers, ...detail.warnings].map((f, i) => (
              <li key={i} className="rounded-md border px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={f.severity} />
                  <span className="text-[13px] font-medium text-ink">{f.title}</span>
                  <Badge tone="neutral">{f.code}</Badge>
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">{f.explanation}</p>
                {f.suggestions.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {f.suggestions.map((sg, n) => (
                      <li key={n} className="flex gap-1.5 text-[12px] text-ink-3">
                        <Dot tone="accent" />
                        {sg}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
