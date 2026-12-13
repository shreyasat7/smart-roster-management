"use client";

import clsx from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";

/*
 * The shared visual system.
 *
 * One set of primitives, so a table on the employees page looks and behaves
 * like a table on the conflicts page. Sizes and colours come from the tokens in
 * globals.css - nothing here invents a new grey.
 */

/* ---------------------------------------------------------------- surfaces */

export function Card({
  children,
  className,
  pad = true,
}: {
  children: ReactNode;
  className?: string;
  pad?: boolean;
}) {
  return (
    <section
      className={clsx(
        "rounded-lg border bg-surface",
        pad && "p-5",
        className,
      )}
      style={{ borderColor: "var(--color-border)" }}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={clsx("flex items-start justify-between gap-4", className)}>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        {description && (
          <p className="mt-1 text-[13px] leading-relaxed text-ink-3">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{title}</h1>
        {description && (
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-3">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ----------------------------------------------------------------- buttons */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  children,
  onClick,
  variant = "secondary",
  size = "md",
  disabled,
  busy,
  type = "button",
  className,
  title,
  full,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  size?: "sm" | "md";
  disabled?: boolean;
  busy?: boolean;
  type?: "button" | "submit";
  className?: string;
  title?: string;
  full?: boolean;
}) {
  const base =
    "inline-flex items-center justify-center gap-1.5 rounded-md border font-medium " +
    "transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap";
  const sizes = { sm: "h-7 px-2.5 text-[12px]", md: "h-9 px-3.5 text-[13px]" };
  const variants: Record<ButtonVariant, string> = {
    primary:
      "border-transparent bg-accent text-white hover:bg-accent-hover " +
      "disabled:hover:bg-accent",
    secondary:
      "border-border-strong bg-surface text-ink " +
      "hover:bg-surface-2 hover:border-ink-4",
    ghost: "border-transparent bg-transparent text-ink-2 hover:bg-canvas",
    danger:
      "border-bad-border bg-bad-soft text-bad " +
      "hover:bg-[#fbdedd]",
  };
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled || busy}
      className={clsx(base, sizes[size], variants[variant], full && "w-full", className)}
    >
      {busy && <Spinner size={13} />}
      {children}
    </button>
  );
}

export function Spinner({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="animate-spin"
      aria-hidden="true"
      style={{ animationDuration: "0.7s" }}
    >
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ badges */

export type Tone = "neutral" | "accent" | "good" | "warn" | "bad" | "info";

const TONE_STYLE: Record<Tone, string> = {
  neutral: "bg-canvas text-ink-2 border-border",
  accent: "bg-accent-soft text-accent border-accent-border",
  good: "bg-good-soft text-good border-good-border",
  warn: "bg-warn-soft text-warn border-warn-border",
  bad: "bg-bad-soft text-bad border-bad-border",
  info: "bg-info-soft text-info border-info-border",
};

export function Badge({
  children,
  tone = "neutral",
  title,
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={clsx(
        "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5",
        "text-[11px] font-medium leading-4 whitespace-nowrap",
        TONE_STYLE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A coloured dot, so status never depends on colour alone. */
export function Dot({ tone }: { tone: Tone }) {
  const colour: Record<Tone, string> = {
    neutral: "var(--color-ink-4)",
    accent: "var(--color-accent)",
    good: "var(--color-good)",
    warn: "var(--color-warn)",
    bad: "var(--color-bad)",
    info: "var(--color-info)",
  };
  return (
    <span
      aria-hidden="true"
      className="inline-block size-1.5 shrink-0 rounded-full"
      style={{ background: colour[tone] }}
    />
  );
}

export const SEVERITY_TONE: Record<string, Tone> = {
  HARD: "bad",
  SOFT: "warn",
  INFO: "info",
  BLOCKING: "bad",
  WARNING: "warn",
};

export function SeverityBadge({ severity }: { severity: string }) {
  const label: Record<string, string> = {
    HARD: "Must fix",
    SOFT: "Preference",
    INFO: "For info",
    BLOCKING: "Blocking",
    WARNING: "Warning",
  };
  return (
    <Badge tone={SEVERITY_TONE[severity] ?? "neutral"}>
      <Dot tone={SEVERITY_TONE[severity] ?? "neutral"} />
      {label[severity] ?? severity}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone: Record<string, Tone> = {
    PUBLISHED: "good",
    DRAFT: "accent",
    ARCHIVED: "neutral",
    ACTIVE: "good",
    INACTIVE: "neutral",
    APPROVED: "good",
    PENDING: "warn",
    REJECTED: "bad",
    CANCELLED: "neutral",
    AVAILABLE: "good",
    CONSUMED: "neutral",
    EXPIRED: "neutral",
    ENTERPRISE: "accent",
    GROWTH: "info",
    STARTER: "neutral",
  };
  const pretty = status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");
  return <Badge tone={tone[status] ?? "neutral"}>{pretty}</Badge>;
}

/* ------------------------------------------------------------------- stats */

export function StatTile({
  label,
  value,
  sub,
  tone = "neutral",
  onClick,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Tone;
  onClick?: () => void;
}) {
  const accent: Record<Tone, string> = {
    neutral: "var(--color-ink)",
    accent: "var(--color-accent)",
    good: "var(--color-good)",
    warn: "var(--color-warn)",
    bad: "var(--color-bad)",
    info: "var(--color-info)",
  };
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      className={clsx(
        "rounded-lg border bg-surface p-4 text-left",
        onClick && "cursor-pointer transition-colors hover:border-ink-4",
      )}
      style={{ borderColor: "var(--color-border)" }}
    >
      <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">
        {label}
      </div>
      <div
        className="nums mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.02em]"
        style={{ color: accent[tone] }}
      >
        {value}
      </div>
      {sub && <div className="mt-1.5 text-[12px] leading-snug text-ink-3">{sub}</div>}
    </Tag>
  );
}

/* ------------------------------------------------------------------ tables */

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={clsx("w-full border-collapse text-[13px]", className)}>{children}</table>
    </div>
  );
}

export function Th({
  children,
  align = "left",
  className,
  width,
}: {
  children?: ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
  width?: number | string;
}) {
  return (
    <th
      style={{ width }}
      className={clsx(
        "sticky top-0 z-10 border-b bg-surface-2 px-3 py-2",
        "text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-3",
        align === "right" && "text-right",
        align === "center" && "text-center",
        align === "left" && "text-left",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  align = "left",
  className,
  colSpan,
  title,
}: {
  children?: ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
  colSpan?: number;
  title?: string;
}) {
  return (
    <td
      colSpan={colSpan}
      title={title}
      className={clsx(
        "border-b px-3 py-2 align-middle text-ink-2",
        align === "right" && "text-right nums",
        align === "center" && "text-center",
        className,
      )}
    >
      {children}
    </td>
  );
}

export function Tr({
  children,
  onClick,
  selected,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  className?: string;
}) {
  return (
    <tr
      onClick={onClick}
      className={clsx(
        onClick && "cursor-pointer",
        selected ? "bg-accent-soft" : onClick && "hover:bg-surface-2",
        className,
      )}
    >
      {children}
    </tr>
  );
}

/* ------------------------------------------------------------------ inputs */

export function Field({
  label,
  hint,
  error,
  children,
  required,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  required?: boolean;
  className?: string;
}) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1 block text-[12px] font-medium text-ink-2">
        {label}
        {required && <span className="ml-0.5 text-bad">*</span>}
      </span>
      {children}
      {error ? (
        <span className="mt-1 block text-[12px] text-bad">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-[12px] text-ink-3">{hint}</span>
      ) : null}
    </label>
  );
}

const inputClass =
  "h-9 rounded-md border bg-surface px-2.5 text-[13px] " +
  "text-ink placeholder:text-ink-4 " +
  "disabled:bg-canvas disabled:text-ink-3";

/**
 * Controls fill their container unless the caller sets a width.
 *
 * Tailwind resolves two width utilities by stylesheet order, not by the order
 * they appear in the class string, so baking `w-full` into the base class made
 * a caller's `w-[250px]` unreliable. Choosing one or the other here removes
 * the conflict instead of hoping it resolves the right way.
 */
function widthClass(className?: string): string {
  return className && /(^|\s)(w-|min-w-|flex-1)/.test(className) ? "" : "w-full";
}

export function Input({
  value,
  onChange,
  placeholder,
  type = "text",
  disabled,
  invalid,
  min,
  max,
  className,
  onEnter,
}: {
  value: string | number;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: "text" | "number" | "date" | "email" | "month" | "time";
  disabled?: boolean;
  invalid?: boolean;
  min?: number | string;
  max?: number | string;
  className?: string;
  onEnter?: () => void;
}) {
  return (
    <input
      type={type}
      value={value}
      min={min}
      max={max}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && onEnter) onEnter();
      }}
      className={clsx(inputClass, widthClass(className), invalid && "border-bad", className)}
      style={invalid ? undefined : { borderColor: "var(--color-border-strong)" }}
    />
  );
}

export function Textarea({
  value,
  onChange,
  placeholder,
  rows = 3,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <textarea
      value={value}
      rows={rows}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-md border bg-surface px-2.5 py-2 text-[13px] text-ink placeholder:text-ink-4"
      style={{ borderColor: "var(--color-border-strong)" }}
    />
  );
}

export function Select({
  value,
  onChange,
  options,
  disabled,
  invalid,
  className,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string; disabled?: boolean }[];
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  placeholder?: string;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={clsx(inputClass, widthClass(className), "cursor-pointer pr-7", invalid && "border-bad", className)}
      style={invalid ? undefined : { borderColor: "var(--color-border-strong)" }}
    >
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={clsx("flex gap-2.5", disabled ? "opacity-60" : "cursor-pointer")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer accent-accent"
      />
      <span className="min-w-0">
        <span className="block text-[13px] text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-[12px] leading-snug text-ink-3">{hint}</span>}
      </span>
    </label>
  );
}

/* ------------------------------------------------------------------- tabs */

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: string; label: string; count?: number }[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b" role="tablist">
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <button
            key={t.key}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.key)}
            className={clsx(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
              on
                ? "border-accent text-accent"
                : "border-transparent text-ink-3 hover:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="nums ml-1.5 text-[11px] text-ink-4">{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------- empty/error */

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <p className="text-[14px] font-medium text-ink-2">{title}</p>
      {description && (
        <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-3">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Callout({
  tone = "info",
  title,
  children,
  actions,
  className,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx("rounded-md border p-3.5 text-[13px] leading-relaxed", TONE_STYLE[tone], className)}
    >
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={clsx(title && "mt-1")}>{children}</div>}
      {actions && <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function LoadingBlock({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-ink-3">
      <Spinner />
      {label}
    </div>
  );
}

/* ------------------------------------------------------------------- modal */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 520,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/25 p-4 py-[6vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width, maxWidth: "100%" }}
        className="rounded-lg border bg-surface shadow-[0_12px_40px_rgba(16,22,32,0.16)]"
      >
        <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
            {description && (
              <p className="mt-1 text-[13px] leading-relaxed text-ink-3">{description}</p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 -mt-1 rounded p-1 text-ink-3 hover:bg-canvas hover:text-ink"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t bg-surface-2 px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ toasts */

type Toast = { id: number; tone: Tone; message: string };
let pushToast: ((t: Omit<Toast, "id">) => void) | null = null;

export function toast(message: string, tone: Tone = "neutral") {
  pushToast?.({ message, tone });
}

export function ToastHost() {
  const [items, setItems] = useState<Toast[]>([]);

  useEffect(() => {
    pushToast = (t) => {
      const id = Date.now() + Math.random();
      setItems((prev) => [...prev, { ...t, id }]);
      setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== id)), 6000);
    };
    return () => {
      pushToast = null;
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(420px,calc(100vw-2rem))] flex-col gap-2"
      aria-live="polite"
    >
      {items.map((t) => (
        <div
          key={t.id}
          className={clsx(
            "pointer-events-auto flex items-start gap-2 rounded-md border p-3 text-[13px]",
            "shadow-[0_6px_20px_rgba(16,22,32,0.12)]",
            TONE_STYLE[t.tone],
          )}
        >
          <Dot tone={t.tone} />
          <span className="min-w-0 flex-1 leading-snug">{t.message}</span>
          <button
            onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))}
            aria-label="Dismiss"
            className="shrink-0 opacity-60 hover:opacity-100"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------- misc */

export function Meter({ value, tone = "accent" }: { value: number; tone?: Tone }) {
  const colour: Record<Tone, string> = {
    neutral: "var(--color-ink-4)",
    accent: "var(--color-accent)",
    good: "var(--color-good)",
    warn: "var(--color-warn)",
    bad: "var(--color-bad)",
    info: "var(--color-info)",
  };
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-border"
      role="img"
      aria-label={`${Math.round(value)} percent`}
    >
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: colour[tone] }}
      />
    </div>
  );
}

export function KeyValue({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-[11px] font-medium uppercase tracking-[0.05em] text-ink-3">
            {i.label}
          </dt>
          <dd className="mt-0.5 text-[13px] text-ink">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
