# Smart Roster Management & Workforce Intelligence Platform

A browser-based monthly roster system for a CX operations company that runs
customer support, abandoned-cart conversion, retention, NDR management and
escalations for a portfolio of D2C brands.

The scheduling engine is deterministic and the validator is independent of it.
A roster cannot be published until a fresh validation of the **saved rows** —
not the generator's own opinion — reports zero hard-constraint violations.

---

## Quick start

```bash
npm install
cp .env.example .env
npm run setup
npm run dev
```

`npm run setup` generates the Prisma client, creates the SQLite schema and
loads the sample dataset (39 employees, 28 brands, 63 client processes). The
app is then at http://localhost:3000.

Other commands:

```bash
npm test         # 37 automated tests
npm run typecheck
npm run build
npm run db:reset # rebuild the database and reseed
```

No API keys or secrets are required. `.env.example` documents every variable
and contains no credentials.

---

## What the system is for

An ops manager has to produce a roster for next month that keeps every client
commitment while treating 39 people fairly. Those two goals conflict, and most
of the value is in being honest about where.

The system therefore separates four things the brief insists must not be
conflated:

| Concept | Meaning | Example |
|---|---|---|
| **Brand operating calendar** | What the client bought | Solace Sleep support runs 365 days |
| **Process operating requirement** | Per process, not per brand | The same brand's retention desk runs Mon–Fri |
| **Employee personal availability** | Leave, offs, comp-offs, exceptions | Ananya is on approved leave 25–27 March |
| **Roster assignment** | What the engine actually decided | Ananya works Solace Sleep escalations on 24 March |

A public holiday closes a *brand process* whose calendar observes holidays. It
is never, by itself, a day off for an *employee* — someone serving three brands
is off only if all three are closed.

---

## Architecture

```
src/core/        Pure TypeScript domain. No database, no React, no framework.
  calendar.ts         ISO date and ISO-8601 week arithmetic
  operatingCalendar.ts Brand-process calendars, dedication clash, shift overlap
  availability.ts     Hard blocks vs movable offs
  eligibility.ts      Assignment- and skill-based eligibility, date-aware
  engine/             Deterministic generator (7 phases) + pre-flight feasibility
  validation/         Independent validator, 21 issue codes
  analytics/          Coverage, fairness, backup recommendations, blast radius
  scenario/           What-if simulation
src/server/      Prisma access, Zod schemas, CRUD factory, roster service
src/app/api/     53 route handlers
src/app/         14 views
tests/           37 tests
```

The dependency arrow only ever points inward: `src/core` imports nothing from
`src/server` or `src/app`. That is what makes the engine testable from
first principles and the validator genuinely independent.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the detail, and
[docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md) for every judgement call made where
the brief left a gap.

---

## Views

**Plan** — Overview, Monthly roster (editable grid), Approve & publish.
**Intelligence** — Coverage heatmap, Conflict centre, What-if simulator,
Workforce analytics.
**Configure** — Employees, Brands & processes, Pods, Assignments,
Leave & holidays, Scheduling rules, Change history.

Every control works against the real API. There are no placeholder
interactions.

---

## Sample dataset

39 employees across 7 pods (including a 5-person Shared Services Bench),
28 brands, 5 processes, 4 shifts, 63 client processes, 67 assignments,
104 recorded skills, 12 public holidays, 15 leave requests, 7 comp-offs.

**22 of 28 brands (79%) are single-resource**, matching the brief's ~80%.
61 of 63 client processes have exactly one assigned owner.

The data contains designed conflicts, not filler:

- **Ananya Raghunathan** is the sole owner of Solace Sleep escalations and has
  a *pending* emergency leave request for 25–27 March. Approving it breaks
  client coverage, and the simulator proves it before you commit.
- **Kavya Reddy** has a pending request that the team *can* absorb — the
  contrast is the point.
- Several brands run processes on different calendars, so a single employee's
  availability has to be reconciled against several client commitments.

---

## Tell Us How You Think

### 1. How did you model employees, brands, processes, pods and their relationships?

23 normalised tables. The one that carries the weight is **`BrandProcess`** —
the join between a brand and a process. It is not a link row; it is where the
operating calendar, shift, minimum staffing and dedication requirement live.

That is deliberate. "Acme buys customer support" and "Acme buys retention" are
two different commitments with two different calendars, and the brief is
explicit that a brand can run its processes on different schedules. Hanging the
calendar off the brand would have made that impossible to express.

**Eligibility is keyed on the brand-process, never the brand.** An `Assignment`
is `(employee, brandProcess, effectiveFrom, effectiveTo)`. Being assigned to
Acme's support desk tells you nothing about whether that person may run Acme's
retention desk — that needs its own assignment, or at least a recorded skill.
This directly answers the brief's requirement that assignment to a brand must
not imply eligibility for all its processes.

Two distinct kinds of capability:

- **`Assignment`** — standing ownership. Who the engine rosters by default.
- **`EmployeeSkill`** — eligibility only. Makes someone *offerable* as backup
  cover. Never puts them on a roster by itself, and when used, the day is
  flagged `isBackfill` so the manager can see the desk was held by someone
  other than its owner.

`Pod` groups employees and brands for ownership and escalation. It is
deliberately **not** a scheduling constraint — cross-pod backup cover is a
configuration switch, because restricting cover to a pod is an operational
policy, not a law of the domain.

Availability is modelled as four separate tables (`WeeklyOffRule`,
`LeaveRequest`, `CompOff`, `AvailabilityException`) rather than one "absence"
table, because they behave differently: a contractual weekly off is a hard
block that an `AVAILABILITY_OVERRIDE` exception can lift for one day, whereas
approved leave is a hard block that nothing lifts.

All calendar dates are stored as ISO `YYYY-MM-DD` **strings**, never
`DateTime`. A roster day is a civil-calendar fact; storing it as an instant
invites a timezone to silently shift it across a day boundary.

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?

Generation runs in seven ordered phases:

1. **Index** — build availability, eligibility, demand and holiday indexes.
2. **Pre-flight feasibility** — before scheduling anything, check every
   coverage cell has at least one reachable resource. Problems found here are
   reported as `F01`–`F05` with a `BLOCKING` or `WARNING` severity.
3. **Seed** — one row per employee per day, defaulting to WORK, with hard
   blocks already applied.
4. **Grant weekly offs** — each employee's quota per ISO-8601 week.
5. **Idle-day offs** — if nothing a person owns is open and nobody needs them
   as cover, record the day as an off day rather than an idle working day.
6. **Place assignments** — owners onto their own desks.
7. **Repair** — fill remaining gaps with skilled backups, moving movable off
   days where necessary and tracking the cost.

The engine is fully deterministic: no randomness, every candidate list sorted,
stable tie-breaks. Identical input produces byte-identical output, which is
asserted by a test.

Weekly-off placement is a **cost-ranked choice**, not a greedy first-fit. Each
candidate day scores: breaking coverage (500), missing the preferred weekday
(120), weekend relief (−40), leaving an over-limit run (400), and distance from
even spacing (×6). The cheapest wins. An earlier version treated "breaks no
coverage today" as an absolute gate, which clustered off days at week
boundaries and produced 27 over-limit runs; making damage a cost rather than a
gate brought that to 20 with coverage still at 100%.

**Whether the roster is valid is not the engine's call.** `src/core/validation`
re-derives everything from the saved rows and the source data, sharing no code
with the generator. It emits 21 codes:

- **Hard (H01–H12)** — leave conflict, unavailability, not eligible, double
  booking, capacity exceeded, coverage shortfall, non-operating day, shift
  mismatch, weekly-off quota, missing day record, inactive employee, work on a
  contractual off day. Any of these blocks publishing.
- **Soft (S01–S05)** — preferred off violated, workload imbalance, consecutive
  days, weekend imbalance, over-capacity utilisation. Reported, never hidden.
- **Info (I01–I04)** — single point of failure, backfill used, manual override,
  off day moved.

`POST /api/rosters/{id}/publish` re-runs the validator against the stored rows
at that moment and refuses with HTTP 409 if anything hard remains. This is
covered by an integration test that breaks a generated roster with a manual
edit and asserts the refusal.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?

There is no branch in the engine for "single-resource brand". The difference
falls out of the data, which is what makes it robust: with one assigned owner,
the set of candidates for a coverage cell has one member, so the constraint
solver has no slack. The code path is identical.

Where they differ is in **what the system tells you**.

For a sole-owner process, pre-flight emits
`F04_SOLE_OWNER_WEEKLY_OFF_TENSION` as a **WARNING** — this month is still
schedulable, but one person's absence is the only thing between the client and
an uncovered day. The seeded dataset generates 15 of these. They are shown as
"Needs attention", clearly separated from blockers, because a manager shown
fifteen "infeasibilities" on a roster that is in fact publishable will stop
reading them.

The severity split matters:
- **BLOCKING** — no valid roster exists; the month cannot be published as asked.
- **WARNING** — satisfiable, but only by deviating from something.

For a multi-resource process, the engine has choices, so soft constraints
start to bite: it balances load, honours preferred off days where it can, and
spreads weekend work. The fairness analytics only become meaningful here.

The Overview page leads with the single-points-of-failure count, and the
Assignments page leads with "61 of 63 client processes depend on one person",
because that number is the operation's structural risk — not a scheduling
detail.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?

Three things, in order.

**It is detected, not absorbed.** Pre-flight flags the cell before scheduling
starts. If the day is already rostered, the validator emits
`H06_COVERAGE_SHORTFALL` naming the brand, the process and the exact date.

**The system looks for a resolution.** The repair phase searches for anyone
with a recorded skill in that process who is free that day, respecting every
hard constraint — including the dedication rule, so it will not propose
somebody already holding a dedicated desk in an overlapping shift. If it finds
someone, the desk is covered and the day is flagged `I02_BACKFILL_USED`.

**If there is no resolution, it says so rather than inventing one.** The
roster is returned `feasible: false` with a BLOCKING infeasibility, publishing
is refused, and the Conflict centre explains what needs attention with a
concrete recommendation.

The backup recommender ranks candidates by skill level, pod proximity, current
load and continuity, and — importantly — **lists blocked candidates with the
reason they are blocked**. An earlier version suggested a colleague who was
already on another escalations desk that evening; the engine would then have
refused the suggestion, sending the manager down a dead end. It now reports
"0 candidates, 3 blocked" with each reason, which is less flattering and far
more useful.

This is the exact scenario seeded into the sample data. Ananya Raghunathan
solely owns Solace Sleep escalations; her pending leave for 25–27 March, run
through the simulator, returns **BREAKS_COVERAGE** with four uncovered
client-days and seven hard violations, listing the affected cells — *before*
anyone commits to approving it.

### 5. How does your system handle conflicting requirements or insufficient staffing?

By ranking constraints explicitly and never silently resolving a conflict.

**Hard constraints** cannot be traded: approved leave, contractual weekly offs,
consumed comp-offs, recorded unavailability, pre-joining dates, process
eligibility, one shift per person per day, the dedicated-agent rule, and brand
operating calendars.

**Soft constraints** can: preferred weekly-off weekday, weekend avoidance, even
workload, consecutive-day limits, shift preference.

The brief's example — a required client coverage day outranking a preferred
weekly off — is implemented as the 500-vs-120 cost ratio described above. The
preference loses, and the loss is reported as `S01`, never absorbed.

When two *hard* requirements conflict, the system refuses to pick a winner
silently. A sole owner of an always-open desk cannot both cover the client and
take their contractual weekly off. The engine keeps the client covered,
emits `H09_WEEKLY_OFF_QUOTA`, and marks the roster **invalid** — so it cannot
be published until a human decides. That is a deliberate design choice: the
tool surfaces the trade-off and the manager makes the call.

Insufficient staffing is caught in three independent places: pre-flight
feasibility, the engine's repair phase, and the validator. A test asserts all
three agree when three staff are required and two exist.

Every explanation names the brand, process, dates and people involved, and
carries a recommendation. The Conflict centre groups by severity with filters
by code and pod.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?

**Automated** — anything with a defensible right answer: constructing the
roster, detecting conflicts, computing coverage and fairness, ranking backup
candidates, blast-radius analysis, and validation. These are deterministic,
auditable and faster than a person.

**Left to humans** — anything requiring judgement or carrying consequences
outside the tool:

- **Publishing.** People arrange their lives around a published roster. It is
  always an explicit action, gated on a fresh independent validation, and the
  refusal explains itself.
- **Approving leave.** The system computes and shows the blast radius; it does
  not decide. A request that breaks coverage might still be the right call for
  a family emergency — that is a management decision, not a scheduling one.
- **Resolving conflicts.** The system recommends; it never silently reassigns
  work to make a number look better.
- **Manual roster edits.** An ops manager often knows something the data does
  not. Edits are always accepted — then immediately re-validated, with the
  consequences shown. The tool informs, it does not obstruct.
- **Accepting a trade-off.** Soft violations are surfaced for a human to accept.

The dividing line: **automate the computation, leave the commitment.** Anything
that changes what a person or a client experiences needs a human to own it.

Everything is recorded in an audit log — including the engine's own actions —
because automation a manager cannot audit is automation they cannot trust.

### 7. If the company doubled its team and brand count, what would you change about your solution?

At 80 employees and 56 brands the design holds — the engine is roughly
O(days × employees × processes) and currently generates a 39-person,
63-process month in about 44 ms, so doubling both stays well inside a
request. Three things would need attention:

**Database.** SQLite was chosen for zero-setup reviewability. At that scale
I would move to PostgreSQL. The only code that changes is the Prisma
datasource — all queries are already Prisma, and no raw SQL is used.

**Roster generation moves off the request path.** Still fast enough in
principle, but a 30-second request is a bad experience and a bad failure mode.
I would queue generation as a job and stream progress.

**The scheduling model itself is where the real work is.** The current engine
is a deterministic constructive heuristic with a repair phase. That is the
right choice today: it is explainable, and an ops manager can read the decision
log and see *why* their roster looks the way it does. At double the size the
soft-constraint space grows faster than the hard one, and a repair heuristic
will start leaving quality on the table. I would introduce a proper solver
(CP-SAT or similar) for the optimisation pass, **keeping the current engine as
the explainer and the validator unchanged** — a solver that cannot explain
itself is a hard sell to the person who has to defend the roster to their team.

Smaller items: paginate the roster grid rather than rendering a full month
(currently ~1,200 cells, fine; ~2,500 would need virtualising), index
`RosterDay` on `(rosterId, date)`, and add per-pod permissions so a pod lead
sees their own team rather than all 80 people.

I would **not** change the core model. Keying eligibility on the brand-process
and separating the four calendar concepts is what makes the system scale
conceptually — those decisions get more valuable with more brands, not less.

### 8. If you had one additional week to work on this, what would you improve first?

**First: the consecutive-day distribution.** The honest weak spot. The roster
meets every weekly-off quota — zero weeks below quota, zero `H09` violations —
but 20 employees work a stretch longer than their configured limit, reported as
`S03`. I tuned the over-run cost and measured it: at a weight of 900 the engine
starts dropping client coverage (3 uncovered cells). So this is a genuine
structural trade-off in the seeded data, not a bug — but a better algorithm
should find schedules that satisfy both, and a local-search improvement pass
over the generated roster is the obvious way to get there.

**Second: the structural fix, surfaced as a product feature.** 61 of 63 client
processes have one owner. No scheduling algorithm can fix that. I would build a
"resilience planner" that identifies the highest-risk single points of failure
weighted by client tier, and recommends the specific cross-training that would
remove the most risk for the least effort. That turns the tool from one that
reports fragility into one that reduces it.

**Third: multi-month continuity.** Each month is currently generated
independently, so a stretch spanning a month boundary is not seen. ISO weeks
already cross the boundary correctly, but the consecutive-day check resets.

Then: real authentication and roles, notifications on publish and roster
change, and an undo for manual edits (the audit log already stores before/after
state, so the data is there — only the action is missing).

---

## Testing

```bash
npm test
```

37 tests, all passing.

- **`tests/scenarios.test.ts`** — 20 enumerated scenarios plus 8 edge cases.
  Every one runs the real engine and then checks the result with the real
  validator. Covers: single-resource coverage, sole-owner absence with and
  without a qualified backup, multi-resource absorption, all five calendar
  types, optional holidays, per-process calendars within one brand, contractual
  vs preferred offs, comp-offs, joining dates, brand-vs-process eligibility,
  multi-brand employees, shift overlap, dedicated-desk clashes, coverage
  overrides, impossible staffing, and determinism under infeasibility.
- **`tests/publish-gate.test.ts`** — the brief's central requirement, against a
  real database: generate → publish → refuse double publish → refuse editing a
  published roster → break a draft with a manual edit → **publishing refused**
  → regenerate keeping the pinned edit → publish → rollback re-validates first
  → audit trail complete.
- **`tests/engine.smoke.test.ts`** — determinism and a complete simple roster.

Integration tests run against a throwaway SQLite file in a temp directory and
never touch the development database.

Two bugs were found by writing these tests and are fixed: the rescue-budget
reserve was applied on days when nothing was open (so a sole owner whose only
client was closed on Sundays never got a Sunday off), and assignment effective
dates were ignored inside the month (someone transferred onto a desk on the
20th was rostered on it from the 1st).

---

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). A `Dockerfile` is included and
the app builds to a standalone Next.js output.

---

## Further reading

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — layers, data model, engine phases
- [docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md) — every judgement call and known limitation
- [docs/APPROACH.md](docs/APPROACH.md) — how the problem was broken down
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) — walkthrough for the demo video
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — deploying and operating the app
