"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Button, Checkbox, Field, Input, Modal, Select, Textarea, toast,
} from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useAction } from "@/lib/hooks";
import { WEEKDAY_SHORT } from "@/lib/format";

/*
 * A small form harness for the configuration pages.
 *
 * Seven pages create and edit records that differ only in their fields, and
 * all of them need the same three things: server-side field errors shown next
 * to the right input, a confirmation before a delete, and a refusal from the
 * server rendered as an explanation rather than a silent failure. Declaring
 * the fields is enough; the behaviour is identical everywhere.
 */

export type FieldSpec =
  | { key: string; label: string; type: "text" | "email" | "number" | "date"; required?: boolean; hint?: string; min?: number; max?: number; placeholder?: string; half?: boolean }
  | { key: string; label: string; type: "textarea"; hint?: string; placeholder?: string }
  | { key: string; label: string; type: "select"; options: { value: string; label: string }[]; required?: boolean; hint?: string; placeholder?: string; half?: boolean }
  | { key: string; label: string; type: "checkbox"; hint?: string }
  | { key: string; label: string; type: "daylist"; hint?: string };

export function CrudModal({
  open,
  title,
  description,
  fields,
  initial,
  submitLabel = "Save",
  onClose,
  onSubmit,
  extra,
}: {
  open: boolean;
  title: string;
  description?: string;
  fields: FieldSpec[];
  initial: Record<string, unknown>;
  submitLabel?: string;
  onClose: () => void;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
  extra?: ReactNode;
}) {
  const [values, setValues] = useState<Record<string, unknown>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const { busy, run } = useAction();

  useEffect(() => {
    if (open) {
      setValues(initial);
      setErrors({});
      setFormError(null);
    }
    // Reset only when the modal opens, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (key: string, value: unknown) => setValues((v) => ({ ...v, [key]: value }));

  const submit = () =>
    run(() => onSubmit(values), {
      onError: (e: ApiError) => {
        const fields_ = e.fields;
        if (Object.keys(fields_).length > 0) {
          setErrors(fields_);
          setFormError(null);
        } else {
          setFormError(e.message);
        }
      },
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} busy={busy}>{submitLabel}</Button>
        </>
      }
    >
      <div className="grid gap-3.5 sm:grid-cols-2">
        {fields.map((f) => {
          const err = errors[f.key];
          const value = values[f.key];
          const span = "half" in f && f.half ? "" : "sm:col-span-2";

          if (f.type === "checkbox") {
            return (
              <div key={f.key} className={span}>
                <Checkbox
                  checked={Boolean(value)}
                  onChange={(v) => set(f.key, v)}
                  label={f.label}
                  hint={f.hint}
                />
              </div>
            );
          }
          if (f.type === "daylist") {
            const days = String(value ?? "").split(",").filter(Boolean);
            return (
              <Field key={f.key} label={f.label} hint={f.hint} error={err} className={span}>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAY_SHORT.map((d, i) => {
                    const on = days.includes(String(i));
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          const next = on ? days.filter((x) => x !== String(i)) : [...days, String(i)];
                          set(f.key, next.sort().join(","));
                        }}
                        className={
                          "rounded-sm border px-2 py-1 text-[12px] font-medium transition-colors " +
                          (on
                            ? "border-accent-border bg-accent-soft text-accent"
                            : "border-border-strong bg-surface text-ink-3 hover:text-ink")
                        }
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </Field>
            );
          }
          if (f.type === "textarea") {
            return (
              <Field key={f.key} label={f.label} hint={f.hint} error={err} className={span}>
                <Textarea value={String(value ?? "")} onChange={(v) => set(f.key, v)} placeholder={f.placeholder} />
              </Field>
            );
          }
          if (f.type === "select") {
            return (
              <Field key={f.key} label={f.label} hint={f.hint} error={err} required={f.required} className={span}>
                <Select
                  value={String(value ?? "")}
                  onChange={(v) => set(f.key, v)}
                  options={f.options}
                  placeholder={f.placeholder}
                  invalid={Boolean(err)}
                />
              </Field>
            );
          }
          return (
            <Field key={f.key} label={f.label} hint={f.hint} error={err} required={f.required} className={span}>
              <Input
                type={f.type}
                value={value == null ? "" : String(value)}
                onChange={(v) => set(f.key, f.type === "number" ? (v === "" ? "" : Number(v)) : v)}
                placeholder={f.placeholder}
                min={f.min}
                max={f.max}
                invalid={Boolean(err)}
              />
            </Field>
          );
        })}
        {extra && <div className="sm:col-span-2">{extra}</div>}
        {formError && (
          <div className="sm:col-span-2">
            <div className="rounded-md border border-bad-border bg-bad-soft p-3 text-[13px] leading-relaxed text-bad">
              {formError}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Confirm before deleting, and show the server's refusal if it declines. */
export function DeleteModal({
  open,
  what,
  detail,
  onClose,
  onConfirm,
}: {
  open: boolean;
  what: string;
  detail?: ReactNode;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const { busy, run } = useAction();

  useEffect(() => {
    if (open) setRefusal(null);
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={520}
      title={`Delete ${what}?`}
      description="This cannot be undone. If other records depend on it, the deletion will be refused and explained."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            busy={busy}
            onClick={() => run(onConfirm, { onError: (e) => setRefusal(e.message) })}
          >
            Delete
          </Button>
        </>
      }
    >
      {detail}
      {refusal && (
        <div className="mt-3 rounded-md border border-bad-border bg-bad-soft p-3 text-[13px] leading-relaxed text-bad">
          {refusal}
        </div>
      )}
    </Modal>
  );
}

/** Shared create/update/delete calls with toasts, so pages stay declarative. */
export function useCrud(resource: string, label: string, reload: () => Promise<void>) {
  return {
    create: async (values: Record<string, unknown>) => {
      await api.post(`/${resource}`, clean(values));
      await reload();
      toast(`${label} created.`, "good");
    },
    update: async (id: string, values: Record<string, unknown>) => {
      await api.patch(`/${resource}/${id}`, clean(values));
      await reload();
      toast(`${label} updated.`, "good");
    },
    remove: async (id: string) => {
      await api.del(`/${resource}/${id}`);
      await reload();
      toast(`${label} deleted.`, "good");
    },
  };
}

/** Blank strings mean "not set" in a form, but the API wants null or absence. */
function clean(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === "") {
      out[k] = null;
      continue;
    }
    out[k] = v;
  }
  return out;
}
