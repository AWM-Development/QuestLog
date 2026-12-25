# T-248 — The shift picker reads issues and committed plans

Milestone ref: M-AUTOPILOT.32 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-246 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-248-picker-reads-issues

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/pick-tickets.ts
  - packages/ci/src/pick-tickets.test.ts
  - packages/ci/src/issues.ts
  - packages/ci/src/plan-scope.ts
  - scripts/start-shift.sh

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, `pick-tickets.ts` takes its tickets from issues. When it is `files`, behaviour is unchanged.
  2. Only open issues opened by `ticketAuthor` and labelled ready are candidates. Issue comments are never read.
  3. Plans live in `Docs/tickets/plans/T-###.md` on develop, committed by the orchestrator: `Priority:` and the `## Plan` section, including Files in scope.
  4. A ticket is P0 if either its plan file or its issue label says P0.

Out of scope: Guards (T-249), morning report (T-250), board (T-251), routine and command text (T-252).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with `files`, the existing picker tests pass unedited
  - with `issues`, an issue opened by another login, one without the ready label and a self-filed P0 are each skipped with a reason
  - a failed issue listing picks nothing and prints `PICK_FAILED`

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.32), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** The night shift can choose its work from GitHub issues once the switch is flipped; until then nothing changes.

**Steps:**
  1. Failing tests first — `packages/ci/src/pick-tickets.test.ts`, new cases only; no existing one is edited. Extend the CLI fixture through a new helper that commits a `budget.json` with `ticketSource: "issues"` and plan files, with a fake `gh` answering by path.
  2. Add `ticketConfigAt(repoRoot, ref)` and `planPath(id)` (`Docs/tickets/plans/<id>.md`) to `packages/ci/src/issues.ts`; T-249 and T-250 reuse both. The first reads `Docs/tickets/budget.json` at the ref through `parseBudgetConfig` and returns `ticketSource` and `ticketAuthor`; `realDeps` in `packages/ci/src/pick-tickets.ts` calls it. No such file means `files` (the existing CLI fixtures have none); an unreadable one throws, so the run prints `PICK_FAILED`. In `files` mode the code path is today's.
  3. In `issues` mode, build the same `Repo` from `listIssueTickets`:
     - `tickets`: open issues. `doneIds`: ids of closed issues. `blockedIds`: open issues with `status:blocked`.
     - `content`: a `# <id> — <title>` line made from the issue's title without its `T-###` prefix (the picker prints its title from that line, and imported bodies don't have it), then the issue body up to its first `## Plan` line, then the `## Plan` section of `Docs/tickets/plans/<id>.md` at the ref. A plan written only in an issue body must never count.
     - `status:ready` means nothing but other tickets stands in the way: a ticket with an open blocker is still `status:ready` and is skipped as blocked. That is how it becomes pickable when the blocker closes, with no relabelling.
     - `Blocked on` comes from `listBlockers`, called only for issues that are otherwise candidates, not from the body text.
  4. Give `TicketDoc` three optional fields that `files` mode never sets: `priority`, `blockedOn` and `skip`. `pickTickets` uses each when present, else parses `content` as now.
     - `priority`: `P0` if the plan file or the label says so; otherwise the label, then the plan file, then `P1`. A plan file whose priority can't be read keeps today's "can't be read" skip.
     - `skip`, checked first in `whyNot`: opened by a login other than `ticketAuthor` (compare without case); has a `gate:` label or a `G-###` title; not labelled `status:ready`. Each gives its own reason.
  5. The self-filed P0 rule must see the combined priority, so a `priority:P0` label on a self-filed ticket is skipped too.
  6. Update the comment on `ticketSource` in `budget-guard.ts`, which says nothing switches on it.

**Reuse map:**
  - issues and blockers → `listIssueTickets`, `listBlockers` in `packages/ci/src/issues.ts`
  - config → `parseBudgetConfig`, imported as `packages/ci/src/probe-issues.ts` does
  - reading a file at a ref → `readFileAtRef`; priority in a plan file → `ticketPriority` (both `packages/ci/src/guard-utils.ts`)
  - a fake `gh` that answers by path through real `jq` → `packages/ci/src/issues.test.ts`

**New abstractions allowed:** `ticketConfigAt` and `planPath` in `issues.ts`; one function in `pick-tickets.ts` that turns issues into `Repo` fields; the three optional `TicketDoc` fields

**Files in scope:**
  - packages/ci/src/pick-tickets.ts
  - packages/ci/src/pick-tickets.test.ts
  - packages/ci/src/issues.ts
  - packages/ci/src/issues.test.ts
  - packages/core/src/usage-capture/budget-guard.ts

**Tests:** the exit conditions, plus: a plan only in the issue body is ignored; P0 from the label alone and from the plan file alone; an open blocker skips and a closed one doesn't. All fail before and pass after. Every existing picker test passes unedited.

**Risk:** escalate — factory controls (`packages/ci/`), so Alex approves the merge.

**Agent:** Sonnet
