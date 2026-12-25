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
  - packages/ci/src/write-shift-record.ts
  - packages/ci/src/morning-facts.ts
  - packages/ci/src/pulls.ts (`commandLines`; read only)
  - packages/ci/src/import-tickets.test.ts
  - turbo.json

Mockup: none

Runner: claude-code

Model: sonnet

Scope: Five small things left from T-247, T-249 and T-250, all wanted before T-253. Alex asked for the fifth.
  1. The gate guard passes the ticket author to `listBlockers`, as the picker does since T-250.
  2. `turbo.json`: the `@questlog/ci#test` inputs include `packages/core/src/usage-capture/**`, which the guards import. Without it CI can replay an old pass.
  3. `shift-wrapup.ts` says a wrong `--filed` id "has no ticket file on the shift's branch". With `ticketSource: issues` it should say there is no such issue.
  4. The `import-tickets.test.ts` case "ends with the counts on" fails now and then: its fake `gh` exits without reading its input. Make it read the input first.
  5. When a shift can't read the issues, the record says only that they "couldn't be listed" and the reason stays in the shift's own output. Try the read a second time after a short wait. If it still fails, put the reason in the record and in the morning facts, so the email says why.

Out of scope: Any other change to the guards, the import or the shift record.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a gate guard test fails if the author is not passed
  - the `@questlog/ci#test` hash changes when a file in `packages/core/src/usage-capture/` changes
  - the flaky case passes 30 times in a row
  - an issue read that fails once and then works records normal states and no warning
  - one that fails twice puts the reason from `gh` in the record's Problems line and in the morning facts' `errors`, tested with a stand-in `gh` that writes to stderr

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.39), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** The ticket switch starts with no known loose ends in the factory's checks.

**Steps:**
  1. Failing tests first for items 1, 3 and 5 — `packages/ci/src/gate-guard.test.ts` (its CLI cases with a stand-in `gh`, since `realDeps` isn't exported), `packages/ci/src/write-shift-record.test.ts`, `packages/ci/src/morning-facts.test.ts`.
  2. `packages/ci/src/gate-guard.ts`: `realDeps` gives `listBlockers` the login `ticketConfigAt` returned.
  3. `packages/ci/src/shift-wrapup.ts`: the message depends on the source; `packages/ci/src/write-shift-record.ts` already knows it and passes it in.
  4. `turbo.json`: one input line beside `packages/core/src/db/migrate.ts`.
  5. `packages/ci/src/import-tickets.test.ts`: start both handlers in the `it.each` with `cat >/dev/null;`, as `created` does. Loop only that case 30 times.
  6. `packages/ci/src/write-shift-record.ts`: read the issues again once, after a wait the tests can set to zero. On a second failure add the reason after `BLOCKED_UNKNOWN`: the first non-empty line of the error's `stderr`, cut to 200 characters. Not its `message`, whose first line is only the command that ran. With no `stderr`, use the error's `code` (such as `ETIMEDOUT`), else `no reason given; see the shift's output`. `packages/ci/src/morning-facts.ts` copies that reason from the line into its `errors` entry. Only failures of our own `gh` and `git` calls go there, never issue text.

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
  - packages/ci/src/morning-facts.ts
  - packages/ci/src/morning-facts.test.ts
  - packages/ci/src/import-tickets.test.ts
  - turbo.json

**Tests:** items 1, 3 and 5 fail before and pass after. Show the task hash before and after for item 2, and the 30 passes for item 4, in the report.

**Risk:** escalate — factory controls, so Alex approves the merge.

**Agent:** Sonnet
