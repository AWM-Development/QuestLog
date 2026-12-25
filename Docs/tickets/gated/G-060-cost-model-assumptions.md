# G-060 — What an hour of Alex's time and a ticket's human effort are worth

Gate type: 🧠 strategy

Milestone ref: `Docs/milestones/MILESTONES_V1_2_MCP.md` — M-OBS.7

Opened: 2026-12-25 — filed by the night shift while planning T-051

Context files (load ONLY these):
  - Docs/tickets/backlog/T-051-cost-model-config.md

Open question: Which hourly rate, review minutes per ticket, and human hours per ticket size (XS, S, M, L, D) should the cost comparison use, or should it be dropped?

Blocks: T-051 (M-OBS.7)

Notes: T-051 says these numbers are Alex's own assumptions, but gives no hourly rate or review time, offers hours only as an example for S, M and L, and predates the XS and D sizes. An agent would have to invent them. The repo is public, so whatever is written there is too.

## Why now

The observability database has an empty `cost_vs_human_equivalent` column waiting for this; the dashboard shows nothing for it yet. Nothing else depends on it.

## Options

- **A. Alex supplies the numbers.** The dashboard can then say how much cheaper a ticket was than hand-writing it. The rate is visible in a public repo.
- **B. Hours only, no rate.** Compare agent cost per ticket with hours of human work saved. Nothing personal is published, but there is no single ratio.
- **C. Drop it.** Agent cost per ticket is already recorded. Archive T-051 and remove the empty database column later.

## Recommendation

C, unless the comparison is wanted for showing the project to others. The result would be a guess divided by a guess, and review time is already falling as agents merge routine work. If it is wanted, B avoids publishing a rate.

## If Alex says yes

A or B: T-051 runs as written, with his numbers and all five sizes. C: T-051 is archived.

## Hard to undo

A published rate stays in the repo's history. Everything else is easy to change.
