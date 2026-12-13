# Approach note

## How I read the problem

The brief asks for a roster tool, but the sentence that actually defines the
product is this one:

> If the scheduling requirements cannot all be satisfied, the application
> should identify the conflict and explain what needs attention rather than
> silently generating an invalid roster.

That reframes the task. The hard part is not producing a schedule — it is
being trustworthy about one. A tool that always returns a roster is easy and
useless, because the manager cannot tell a good month from a broken one.

So the organising principle became: **the system must be able to say no, and
say why.** Everything else followed from that.

## What I built first

I built the domain core before any UI. `src/core` is pure TypeScript with no
database, no React and no framework imports. That constraint was not
aesthetic — it was what made it possible to write a validator that genuinely
cannot agree with the generator by accident, and to test the engine from
hand-written inputs a human can read in full.

Order of work:

1. **Read the brief and extract the conflicts in it.** The 10–12 brands vs
   ~80% single-resource vs 30+ employees arithmetic does not close. I resolved
   it in favour of the ratio, which is the thing that drives the scheduling
   behaviour, and documented the decision.
2. **Model the data.** The single most consequential decision was keying
   eligibility on `BrandProcess` rather than `Brand`. The brief says assignment
   to a brand must not imply eligibility for every process; hanging the
   calendar and the assignment off the join makes that structurally impossible
   to get wrong, rather than a rule someone has to remember.
3. **Separate hard from soft, explicitly.** Not as a comment — as two different
   mechanisms. Hard constraints are never offered to the engine as candidates.
   Soft constraints are costs that compete with each other.
4. **Build the generator.** Deterministic, seven phases, with a pre-flight
   feasibility check that runs *before* any scheduling so that a structurally
   impossible month is reported as such rather than attempted.
5. **Build the validator independently.** Re-derives everything from stored
   rows. Shares no code with the generator.
6. **Gate publishing on it.** The generator's own verdict is reported but
   never decides.
7. **Then the API, then the views.**

## Decisions I would defend

**Determinism over optimality.** A CP-SAT solver would produce better
soft-constraint outcomes. It could not tell a pod lead why their Tuesday looks
like that. Given a brief that weights conflict explanation above all, a
deterministic constructive heuristic with a readable decision log was the right
trade — and the architecture leaves room to add a solver later as an
optimisation pass behind the same validator.

**Severity on infeasibilities.** An early version reported `feasible: true`
alongside fifteen "infeasibilities", all of which were sole-owner warnings.
That is the kind of thing that trains a manager to ignore the warnings panel.
Splitting `BLOCKING` from `WARNING` and surfacing the counts separately was a
small change with a large effect on whether the output is believable.

**Reporting blocked backup candidates.** The recommender originally suggested
only viable people. It once proposed a colleague already holding a dedicated
escalations desk that evening — advice the engine would then refuse, sending
the manager down a dead end. It now returns "0 candidates, 3 blocked" with the
reason for each. Less flattering output, considerably more useful.

**Accepting manual edits that break the roster.** An ops manager often knows
something the data does not. Blocking the edit would make the tool an obstacle.
The edit is always saved — and immediately re-validated, with the consequences
shown, and publishing refused while anything hard remains. Inform, don't
obstruct.

## Where I used AI tooling

I used an AI coding assistant throughout — for scaffolding, for the repetitive CRUD and
view layers, and as a reviewer of my own logic. The parts that needed me were
the ones where the brief was ambiguous or where the obvious implementation was
subtly wrong: the brand-process keying, the hard/soft split, the severity
distinction, and the three bugs below.

What I would not delegate: deciding what the system should refuse to do.

## What testing changed

Writing the scenario tests changed the product twice, which is the honest
argument for writing them.

A test asserted that a sole owner of a Sunday-closed brand gets Sundays off.
It failed. The cause was that the engine's emergency-cover reserve was being
held even on dates when nothing was open, making an off day unaffordable for a
one-person operation whose only client was shut.

A second test asserted that an assignment starting on the 20th does not roster
someone on the 3rd. It failed. `isAssignmentActiveOn` had been written and
exported but never called anywhere — assignments were treated as active for the
whole month if they overlapped it at all.

Separately, two of my own test expectations turned out to be wrong rather than
the engine: a lone owner of an always-open desk genuinely cannot take a weekly
off, and the engine correctly refuses to pretend otherwise. I changed the tests
to assert that honest behaviour rather than weakening the engine to match my
assumption.

## What I am least satisfied with

Twenty employees work a stretch longer than their configured limit. Every
weekly-off quota is met and coverage is 100%, and I measured that pushing the
over-run penalty harder starts dropping client coverage — so it is a real
trade-off in a 79% single-resource portfolio rather than a defect. But a better
algorithm should find schedules that satisfy both, and I would rather have
built that than another view.
