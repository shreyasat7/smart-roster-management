# Architecture

## Layering

```
src/app/        React views (14) and API route handlers (53)
    |
src/server/     Prisma access, Zod validation, CRUD factory, roster service
    |
src/core/       Pure TypeScript domain. Imports nothing above it.
    |
prisma/         Schema and seed
```

`src/core` has no imports from `src/server`, `src/app`, Prisma or React. It is
plain functions over plain data. Two consequences matter:

- The engine can be tested from hand-written contexts a human can read in full,
  with no database.
- The validator can genuinely be independent of the generator, because neither
  can reach for shared mutable state.

## The core

| Module | Responsibility |
|---|---|
| `types.ts` | Every domain type and the engine config |
| `calendar.ts` | ISO date arithmetic, ISO-8601 week keys, month expansion |
| `operatingCalendar.ts` | Does a brand-process operate on a date; shift overlap; dedication clash |
| `availability.ts` | Hard blocks vs movable offs, per employee per date |
| `eligibility.ts` | Who may serve what, and from which date |
| `engine/planState.ts` | All mutable roster state; every mutation goes through it |
| `engine/feasibility.ts` | Pre-flight analysis (`F01`–`F05`) |
| `engine/generate.ts` | The seven-phase generator |
| `engine/score.ts` | Soft-constraint scoring |
| `validation/codes.ts` | 21 issue codes with explanations and recommendations |
| `validation/validate.ts` | The independent validator |
| `analytics/*` | Coverage matrix, fairness, backup recommendations, blast radius, strategy comparison |
| `scenario/simulate.ts` | What-if simulation |

## Data model

23 Prisma models. The ones that carry the design:

**`BrandProcess`** — the join of a brand and a process, and the home of the
operating calendar, shift, `minStaffPerDay`, `minStaffWeekend` and
`requiresDedicatedAgent`. Everything about *what the client bought* lives here,
not on `Brand`.

**`Assignment`** — `(employeeId, brandProcessId, effectiveFrom, effectiveTo)`.
Standing ownership, with a validity window. The window is honoured per date,
not per month.

**`EmployeeSkill`** — `(employeeId, processId, level)`. Eligibility only. A
skill makes someone offerable as backup; it never rosters them.

**`WeeklyOffRule`** — `(employeeId, dayOfWeek, kind)` where kind is `FIXED`
(contractual, a hard constraint) or `PREFERRED` (soft). Distinct from
`Employee.preferredWeeklyOffs`, which is the lightweight preference used when
no contractual rule exists.

**`CoverageOverride`** — raises `minStaff` for a brand-process on a specific
weekday or a specific date. This is how "we need three people on Mondays" is
expressed without special-casing the engine.

**`Roster` / `RosterDay` / `RosterAssignment`** — a roster is a version.
`RosterDay` is one employee on one date with a `dayType`; `RosterAssignment`
is one desk they held that day. `Roster.parentRosterId` links a revision to
what it revised, and `status` is `DRAFT` / `PUBLISHED` / `ARCHIVED`.

**`ValidationRun` / `ValidationIssue`** — a validation is a stored artefact,
not a transient computation, so "what did the validator say when this was
published" is answerable later.

### Conventions

- All calendar dates are ISO `YYYY-MM-DD` **strings**. Never `DateTime`.
  A roster day is a civil-calendar fact; an instant invites a timezone to shift
  it across a day boundary.
- `dayOfWeek` is `0 = Sunday … 6 = Saturday`, everywhere.
- Weeks are ISO-8601 (Monday–Sunday). A week with fewer than
  `WEEK_QUOTA_MIN_DAYS = 4` days inside the month is not held to the off quota.

## Generation

Seven phases, in order:

1. **Index** — availability, eligibility, demand, holidays.
2. **Pre-flight feasibility** — every coverage cell checked for a reachable
   resource before any scheduling. Emits `F01`–`F05`, each tagged `BLOCKING`
   or `WARNING`.
3. **Seed** — one `RosterDay` per employee per date, hard blocks applied.
4. **Grant weekly offs** — cost-ranked choice per employee per ISO week.
5. **Idle-day offs** — release someone whose desks are all closed, provided
   nobody needs them as cover.
6. **Place assignments** — owners onto their own desks.
7. **Repair** — fill gaps with skilled backups, moving movable offs where
   needed, tracking cost against a rescue budget.

### Determinism

No randomness anywhere. Every candidate list is sorted before iteration and
every tie-break is stable. `generateRoster(ctx)` twice on equal input produces
byte-identical `days` and `infeasibilities`, asserted by tests — including on
a context that cannot be fully satisfied.

### The rescue budget

The repair phase can only promise cover it can deliver, so the engine tracks a
per-date budget of how many people could take over somebody else's dedicated
desk. `RESCUE_BUDGET_RESERVE = 1` keeps one floating body back for emergencies
— but only on dates where something is actually open. (Applying the reserve on
a closed day was a bug: it made an off day unaffordable for a one-person
operation whose only client was shut.)

### Weekly-off cost model

Every candidate day for an employee's weekly off is scored, cheapest wins:

| Factor | Weight |
|---|---|
| Breaks coverage | +500 |
| Not their preferred weekday | +120 |
| Weekend, and they avoid weekend work | −40 |
| Leaves a run longer than their limit | +400 |
| Distance from even spacing | ×6 |

These are all *soft* preferences traded against each other. None of them can
override a hard constraint — the engine simply never offers a candidate that
would break one.

## Validation

`validateRoster(ctx, snapshot)` re-derives everything from the stored rows and
the source data. It shares no code with the generator — not a helper, not a
state object. Its codes:

- **H01–H12** (hard, blocks publishing): leave conflict, unavailable, not
  eligible, double booking, capacity exceeded, coverage shortfall,
  non-operating day, shift mismatch, weekly-off quota, missing day record,
  inactive employee, work on a contractual off day.
- **S01–S05** (soft, reported): preferred off violated, workload imbalance,
  consecutive days, weekend imbalance, over-capacity utilisation.
- **I01–I04** (informational): single point of failure, backfill used, manual
  override, off day moved.

Every issue carries a human explanation and, where one exists, a concrete
recommendation.

## The publish gate

`POST /api/rosters/{id}/publish`:

1. Runs a **fresh** validation against the currently stored rows.
2. Refuses with HTTP 409 and the blocking issues if `hardCount > 0`.
3. Refuses if already published or archived.
4. On success, archives any previously published version for that month
   (never deletes), stamps `publishedAt` / `publishedBy`, writes an audit entry.

The generator's own `feasible` flag is reported alongside but is never the
deciding vote. `rollback` re-validates the target version before making it
current, because data moves on: a roster valid when it was built can be invalid
today.

## API

53 route handlers under `src/app/api`. 14 CRUD resources are generated from a
single `resource()` factory, each with its own include, ordering, filters,
audit description and delete guards. Guards refuse and explain — deleting a pod
that still holds employees returns 409 with the reason, rather than cascading.

Errors are uniform: Zod failures become 422 with per-field messages, Prisma
P2002 becomes 409 naming the conflicting field, P2025 becomes 404.

Roster operations: `generate`, `validate`, `publish`, `regenerate`, `rollback`,
`day` (manual edit), `coverage`, `conflicts`, `fairness`, `blast-radius`,
`backups`, `export` (CSV, long and grid layouts, with a formula-injection
guard). Plus `simulate`, `compare`, `feasibility`, `scenarios`, `config`,
`reference`, `overview`, `audit`, `health`.
