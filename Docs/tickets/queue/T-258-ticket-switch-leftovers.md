# T-258 — Leftovers before the ticket switch

Milestone ref: M-AUTOPILOT.39 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: no

Priority: P1

Self-filed: cleanup

Branch: feat/m-autopilot/t-258-ticket-switch-leftovers

Context files (load ONLY these):
  - packages/ci/src/gate-guard.ts
  - packages/ci/src/issues.ts (`listBlockers`)
  - packages/ci/src/shift-wrapup.ts
  - packages/ci/src/import-tickets.test.ts
  - turbo.json

Mockup: none

Runner: claude-code

Model: sonnet

Scope: Four small things the reviews of T-247, T-249 and T-250 left, all wanted before T-253.
  1. The gate guard passes the ticket author to `listBlockers`, as the picker does since T-250.
  2. `turbo.json`: the `@questlog/ci#test` inputs include `packages/core/src/usage-capture/**`, which the guards import. Without it CI can replay an old pass.
  3. `shift-wrapup.ts` says a wrong `--filed` id "has no ticket file on the shift's branch". With `ticketSource: issues` it should say there is no such issue.
  4. The `import-tickets.test.ts` case "ends with the counts on" fails now and then: its fake `gh` exits without reading its input. Make it read the input first.

Out of scope: Any other change to the guards, the import or the shift record.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a gate guard test fails if the author is not passed
  - the `@questlog/ci#test` hash changes when a file in `packages/core/src/usage-capture/` changes
  - the flaky case passes 30 times in a row

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.39), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** The ticket switch starts with no known loose ends in the factory's checks.

**Steps:**
  1. Failing tests first for items 1 and 3 — `packages/ci/src/gate-guard.test.ts`, `packages/ci/src/write-shift-record.test.ts`.
  2. `packages/ci/src/gate-guard.ts`: `realDeps` gives `listBlockers` the login `ticketConfigAt` returned.
  3. `packages/ci/src/shift-wrapup.ts`: the message depends on the source; `packages/ci/src/write-shift-record.ts` already knows it and passes it in.
  4. `turbo.json`: one input line beside `packages/core/src/db/migrate.ts`.
  5. `packages/ci/src/import-tickets.test.ts`: start both handlers in the `it.each` with `cat >/dev/null;`, as `created` does. Loop only that case 30 times.

**Reuse map:**
  - passing the author → the `listBlockers` call in `packages/ci/src/pick-tickets.ts`
  - input line → the neighbouring entries in `turbo.json`

**New abstractions allowed:** none

**Files in scope:**
  - packages/ci/src/gate-guard.ts
  - packages/ci/src/gate-guard.test.ts
  - packages/ci/src/shift-wrapup.ts
  - packages/ci/src/write-shift-record.ts
  - packages/ci/src/write-shift-record.test.ts
  - packages/ci/src/import-tickets.test.ts
  - turbo.json

**Tests:** items 1 and 3 fail before and pass after. Show the task hash before and after for item 2, and the 30 passes for item 4, in the report.

**Risk:** escalate — factory controls, so Alex approves the merge.

**Agent:** Sonnet
