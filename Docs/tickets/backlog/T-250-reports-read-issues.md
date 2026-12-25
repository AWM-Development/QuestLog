# T-250 — Morning report and shift record read issues

Milestone ref: M-AUTOPILOT.34 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-248 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-250-reports-read-issues

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/morning-facts.ts
  - packages/ci/src/write-shift-record.ts
  - packages/ci/src/issues.ts
  - Docs/tickets/MORNING_REPORT.md
  - .github/workflows/ticket-status-ledger.yml

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, waiting strategy docs, newly filed tickets and blocked tickets come from issues, with issue links.
  2. Confirm the merge ledger still records a PR whose ticket id is an issue number; add a test or note why none is possible.

Out of scope: Changing the report's layout or what it counts.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with `files`, existing tests pass unedited
  - with `issues`, a fixture gate issue appears among the strategy docs in rank order
  - a failed issue read shows a warning in the facts and does not report zero

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.34), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** Alex's morning email keeps listing decisions, new tickets and blocked work after the switch.

**Steps:**
  1. Failing tests first, new cases only, in `morning-facts.test.ts` and `write-shift-record.test.ts`.
  2. `packages/ci/src/issues.ts`: add `createdAt` and `url` to `IssueTicket` and to the `gh` projection. Give `listBlockers` an optional author argument like the one `listIssueTickets` has: a blocker opened by anyone else is named by its issue number, not its title. The picker passes it.
  3. `packages/ci/src/morning-facts.ts`, `issues` mode (setting from `ticketConfigAt`), reading the list once:
     - `developFiles("Docs/tickets/gated")` becomes open issues with a `gate:` label opened by `ticketAuthor`. The id is the `G-###` in the title, else `#<number>`: `IssueTicket.id` is no use here, since it gives a gate a `T-` id. `Rank:` and `Open question:` are parsed from the body exactly as from a file; the link is the issue.
     - `addedTickets` becomes the bodies of that author's non-gate issues created since then.
     - Issue text from any other login is never passed on: the repo is public.
     - A failed read goes through the file's existing `errors` path, so the report says unknown and not zero.
  4. `packages/ci/src/write-shift-record.ts`, `issues` mode: `blockedIds` is open issues labelled `status:blocked`, and the ids accepted by `--filed` and named in the report title come from issues. `packages/ci/src/shift-title.ts` already matches `Docs/tickets/plans/T-###.md`; add a test for the plans title, and change the file only for the report title's new ids.
  5. Ledger: its branch pattern takes any number, so an issue number already works. Add a test that runs the pattern copied out of the workflow file against `feat/m-x/t-412-slug`, reading the pattern from the file so the two can't drift.
  6. `Docs/tickets/MORNING_REPORT.md`: only if a line is now wrong.

**Reuse map:**
  - setting → `ticketConfigAt` (T-248) in `packages/ci/src/issues.ts`
  - gate fields → the parsing already in `strategyDocs`; split it from the file read, don't copy it
  - a fake `gh` by path → `packages/ci/src/issues.test.ts`

**New abstractions allowed:** none

**Files in scope:**
  - packages/ci/src/issues.ts
  - packages/ci/src/issues.test.ts
  - packages/ci/src/pick-tickets.ts
  - packages/ci/src/pick-tickets.test.ts
  - packages/ci/src/morning-facts.ts
  - packages/ci/src/morning-facts.test.ts
  - packages/ci/src/write-shift-record.ts
  - packages/ci/src/write-shift-record.test.ts
  - packages/ci/src/shift-title.ts
  - Docs/tickets/MORNING_REPORT.md

**Tests:** the exit conditions, plus: another login's gate issue is left out; a blocked issue is recorded as blocked; `--filed` accepts an issue id. All fail before and pass after. Existing tests pass unedited in `files` mode.

**Risk:** escalate — factory controls (`packages/ci/`), so Alex approves the merge.

**Agent:** Sonnet
