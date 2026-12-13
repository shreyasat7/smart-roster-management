# Assumptions, decisions and known limitations

The brief states that not all information required to produce a valid roster
would be provided, and asks that assumptions be made and documented. This is
that document. Everything here is configurable unless stated otherwise.

---

## Dataset shape

**28 brands, not 10–12.** The brief asked for 10–12 brands and ~80% of brands
managed by a single dedicated employee. With 39 employees those two numbers
pull against each other: 12 brands with ~80% single-resource accounts for
roughly 10 people, leaving 29 unexplained. I scaled the brand count up to 28
so that 39 employees, 7 pods and a realistic ~80% single-resource ratio are all
simultaneously true. The ratio the brief cares about is preserved exactly:
**22 of 28 brands (79%) are single-resource**, and 61 of 63 client processes
have exactly one assigned owner.

**A 5-person Shared Services Bench.** Nothing in the brief describes a bench,
but a portfolio that is 79% single-resource cannot absorb a single sick day
without one. The bench is a pod with no brands; its members have recorded
skills but no standing assignments, so the engine treats them as available
cover by default. Without it, the dataset would be structurally unschedulable
the first time anyone took leave — which would have demonstrated nothing.

**Leave is a mix of approved and pending.** 13 approved, 2 pending. The pending
pair are the designed demonstration: Ananya Raghunathan's request breaks client
coverage, Kavya Reddy's does not. The contrast is the point — a tool that
flags everything as a problem is as useless as one that flags nothing.

---

## Domain judgements

**A public holiday is not an employee's day off.** It closes a *brand process*
whose calendar observes holidays. An employee serving three brands is off only
if all three are closed that day. The brief distinguishes brand calendars from
employee schedules; this is the sharp edge of that distinction.

**An optional ("restricted") holiday closes nothing.** It is recorded for
reference. Treating it as a closure would have silently cancelled client
commitments.

**Assignment to a brand never implies eligibility for its processes.** Stated
explicitly in the brief and enforced in the data model: eligibility is keyed on
`BrandProcess`. A test asserts that an employee owning a brand's support desk
is not used to fill the same brand's retention desk.

**A skill is eligibility, not an assignment.** Recording that someone can do
NDR management makes them offerable as backup. It never puts them on a roster
by itself, and when the engine uses them, the day is flagged `isBackfill` so
the manager can see the desk was held by someone other than its owner.

**One employee works at most one shift per day.** Not stated in the brief, but
rostering someone on a day shift and a night shift on the same date is not a
schedule anybody would run. Multiple *desks* within one shift are allowed, up
to `maxDailyAssignments`.

**A "dedicated" process means undivided attention within its shift window.**
One person cannot hold two dedicated desks in overlapping shifts. Overlap is
computed correctly for shifts crossing midnight.

**Approved leave is absolute; a contractual weekly off is not quite.** Nothing
overrides approved leave. A contractual weekly off can be lifted for a single
date by an explicit `AVAILABILITY_OVERRIDE` exception — modelling the real case
where someone agrees to come in.

**Pending leave is not a commitment.** Only `APPROVED` leave blocks. Pending,
rejected and cancelled requests are ignored by the engine, which is why the
approval flow shows you the consequence before you commit.

**Pods are not a scheduling constraint.** They are ownership and escalation
structure. Cross-pod backup cover is a configuration switch
(`allowCrossPodBackfill`), because restricting cover to a pod is an operational
policy, not a property of the domain.

---

## Technical decisions

**ISO date strings, never `DateTime`.** A roster day is a civil-calendar fact.
Storing `2026-03-15` as an instant invites a timezone to shift it across a day
boundary — a class of bug that is invisible in development and catastrophic in
production.

**ISO-8601 weeks (Monday–Sunday) for off quotas.** A week with fewer than
`WEEK_QUOTA_MIN_DAYS = 4` days inside the month is not held to the quota,
because a two-day stub at a month boundary cannot owe a full week's rest. The
employee's entitlement for those days belongs to the adjacent month.

**SQLite.** Chosen so the project runs with `npm run setup` and no external
service, which matters for review. Every query goes through Prisma and no raw
SQL is used, so moving to PostgreSQL is a datasource change.

**The engine is a deterministic constructive heuristic, not a solver.** A
CP-SAT model would find better soft-constraint outcomes. It would not be able
to tell an ops manager *why* their roster looks the way it does. Given the
brief's emphasis on explaining conflicts rather than silently producing
rosters, explainability was the right trade. The decision log is a
first-class output for exactly this reason.

---

## Known limitations

**20 employees work a stretch longer than their consecutive-day limit.**
Reported as `S03_CONSECUTIVE_DAYS`. This is the system's clearest weakness, so
here is the evidence rather than a hand-wave:

- Every weekly-off quota is met. **Zero** weeks below quota, **zero** `H09`
  violations.
- Run-length distribution: `6d:19  7d:4  8d:8  9d:1  10d:5  11d:1  12d:1`.
- I tuned the over-run cost and measured the result. At `OVERRUN_COST = 400`
  (shipped): 20 `S03`, feasible, 100% coverage. At 900: **infeasible, three
  uncovered client-days**.

So the long runs are a genuine structural trade-off in a 79% single-resource
portfolio, not a quota failure and not a bug. A better algorithm — a
local-search improvement pass over the generated roster — should find schedules
that satisfy both, and that is the first thing I would build next.

**Preference satisfaction is 34.8%.** It was 44.4% before the consecutive-day
tuning. I accepted the drop deliberately: fewer over-limit runs is worth more
than more people getting their preferred weekday, and both are soft
constraints that yield to client coverage.

**Months are generated independently.** A working stretch spanning a month
boundary is not seen by the consecutive-day check, which resets. ISO weeks
already cross the boundary correctly, so the off quota is unaffected.

**No authentication.** Every user is the ops manager. The audit log records an
actor name from configuration rather than an authenticated identity. This is
an assignment, not a production system, and adding real auth would not have
demonstrated anything about scheduling.

**No undo for manual edits.** The audit log stores before/after state, so the
data to implement it exists; only the action is missing.

**Soft-constraint weights are global.** They cannot yet be set per pod or per
brand tier.

**Export is CSV only.** Both a long (one row per employee-day-assignment) and a
grid (employees × days) layout, with a BOM for Excel and a formula-injection
guard. No native `.xlsx` or Google Sheets integration.

---

## Changed during development

Two bugs were found by the test suite and fixed, both worth recording because
they were silent:

**The rescue-budget reserve was applied on days when nothing was open.** The
engine holds one floating person back for emergencies. It was doing so even on
dates where no client process operated at all, which made an off day
unaffordable — so a sole owner whose only client was closed on Sundays was
never given a Sunday off, and the validator correctly reported a quota
violation on a roster that should have been perfect.

**Assignment effective dates were ignored inside the month.**
`isAssignmentActiveOn` existed and was exported but never called. An assignment
starting on the 20th was treated as active from the 1st, so someone transferred
onto a desk mid-month was rostered on it for days they did not yet own it.
Ownership lookups are now date-aware.

A third issue was a product defect rather than a logic one: the scheduling
rules page had been written against configuration fields the API does not have,
so several controls would have appeared to work and silently done nothing. It
was rewritten against the real schema and verified to persist.
