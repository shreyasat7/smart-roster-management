"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { monthLabel, shiftMonth } from "@/lib/format";
import { useMonth } from "@/lib/hooks";
import { Button, ToastHost } from "@/components/ui";

/*
 * Navigation is grouped by what the user is doing, not by database table:
 * "Plan" is the monthly cycle, "Intelligence" is the analysis they reach for
 * when something is wrong, and "Configure" is the setup they touch rarely.
 * An ops manager opening this cold should find the roster in one click.
 */
const NAV: { group: string; items: { href: string; label: string; hint: string }[] }[] = [
  {
    group: "Plan",
    items: [
      { href: "/", label: "Overview", hint: "Month at a glance" },
      { href: "/roster", label: "Monthly roster", hint: "Generate and edit" },
      { href: "/approvals", label: "Approve & publish", hint: "Versions and rollback" },
    ],
  },
  {
    group: "Intelligence",
    items: [
      { href: "/coverage", label: "Coverage heatmap", hint: "Where cover is thin" },
      { href: "/conflicts", label: "Conflict centre", hint: "What needs attention" },
      { href: "/simulator", label: "What-if simulator", hint: "Test a change safely" },
      { href: "/analytics", label: "Workforce analytics", hint: "Fairness and load" },
    ],
  },
  {
    group: "Configure",
    items: [
      { href: "/employees", label: "Employees", hint: "People and skills" },
      { href: "/brands", label: "Brands & processes", hint: "Clients and calendars" },
      { href: "/pods", label: "Pods", hint: "Teams and leads" },
      { href: "/assignments", label: "Assignments", hint: "Who owns what" },
      { href: "/calendar", label: "Leave & holidays", hint: "Absence and closures" },
      { href: "/rules", label: "Scheduling rules", hint: "Engine settings" },
      { href: "/audit", label: "Change history", hint: "Who changed what" },
    ],
  },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <div className="flex min-h-screen">
      {/* Mobile nav toggle */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Toggle navigation"
        aria-expanded={open}
        className="fixed left-3 top-3 z-40 rounded-md border bg-surface p-2 lg:hidden"
        style={{ borderColor: "var(--color-border-strong)" }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      <aside
        className={clsx(
          "fixed inset-y-0 left-0 z-30 flex w-[244px] shrink-0 flex-col border-r bg-surface",
          "transition-transform lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="border-b px-4 py-4">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="grid size-7 place-items-center rounded-md bg-accent text-[13px] font-bold text-white"
            >
              R
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold leading-tight text-ink">
                Smart Roster
              </p>
              <p className="truncate text-[11px] leading-tight text-ink-3">
                Workforce intelligence
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {NAV.map((section) => (
            <div key={section.group} className="mb-4">
              <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-ink-4">
                {section.group}
              </p>
              {section.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <NavLink
                    key={item.href}
                    href={item.href}
                    active={active}
                    label={item.label}
                    onNavigate={() => setOpen(false)}
                  />
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t px-4 py-3 text-[11px] leading-snug text-ink-4">
          Deterministic engine with an independent validator. A roster can only be published
          after it passes validation.
        </div>
      </aside>

      {open && (
        <div
          className="fixed inset-0 z-20 bg-black/20 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-5 lg:px-7">{children}</main>
      </div>
      <ToastHost />
    </div>
  );
}

function NavLink({
  href,
  label,
  active,
  onNavigate,
}: {
  href: string;
  label: string;
  active: boolean;
  onNavigate: () => void;
}) {
  const params = useSearchParams();
  const month = params.get("month");
  return (
    <Link
      href={month ? `${href}?month=${month}` : href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "block rounded-md px-2 py-1.5 text-[13px] transition-colors",
        active
          ? "bg-accent-soft font-medium text-accent"
          : "text-ink-2 hover:bg-canvas hover:text-ink",
      )}
    >
      {label}
    </Link>
  );
}

function TopBar() {
  const [month, setMonth] = useMonth();
  return (
    <header className="sticky top-0 z-20 border-b bg-surface/85 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1500px] items-center justify-between gap-3 px-4 py-2.5 pl-14 lg:px-7 lg:pl-7">
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, -1))} title="Previous month">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </Button>
          <div className="min-w-[150px] text-center">
            <p className="text-[14px] font-semibold leading-tight text-ink">
              {monthLabel(month)}
            </p>
            <p className="text-[11px] leading-tight text-ink-3">Planning month</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setMonth(shiftMonth(month, 1))} title="Next month">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </Button>
        </div>

        <input
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          aria-label="Pick planning month"
          className="h-8 rounded-md border bg-surface px-2 text-[13px] text-ink"
          style={{ borderColor: "var(--color-border-strong)" }}
        />
      </div>
    </header>
  );
}
