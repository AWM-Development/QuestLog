# T-251 — Dashboard board reads issues

Milestone ref: M-AUTOPILOT.35 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-246 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-251-board-reads-issues

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/core/src/services/board.service.ts
  - packages/core/src/services/board.service.test.ts
  - packages/shared/src/validators/board.ts
  - apps/server/src/routers/board.ts
  - Docs/tickets/budget.json

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. When `ticketSource` is `issues`, `board.list` builds cards from issues (status from state and labels), keeping the card shape; the card link is the issue.
  2. Keep the 60s cache. Read all issue pages.

Out of scope: Milestone views or writing from the board (archived T-166 to T-169). Visual changes. Importing from `packages/ci`.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - existing board tests pass unedited for `files`
  - with `issues`, fixtures for queued, backlog, in-progress, blocked, gated and done each land in that column
  - a listing with more than one page returns every card

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.35), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** The dashboard board keeps showing every ticket after tickets move to GitHub issues.

**Steps:**
  1. Failing tests first — `packages/core/src/services/board.service.test.ts`, new cases only, with a `GhRunner` fake like `makeGh`.
  2. Move `parseBudgetConfig`, `BudgetConfig`, `ModeLimits` and what only they use out of `packages/core/src/usage-capture/budget-guard.ts` into a new `packages/core/src/usage-capture/budget-config.ts`; `budget-guard.ts` re-exports them, so its other importers don't change. The board imports the new file. `budget-guard.ts` and `capture-usage.ts` run a command when they are the program's entry point, and in the server's single-file bundle that check is true for them, so importing either makes the built server exit at startup. Nothing the new file imports may have such a block.
     Then, on a cache miss in `packages/core/src/services/board.service.ts`, fetch `Docs/tickets/budget.json` from `develop` through the same contents call the ticket files use, and read it with `parseBudgetConfig`. Empty content means `files` (what the existing fake returns for a path it doesn't know); invalid content throws. Cache the resulting cards for 60s as now, so the setting is re-read with them.
  3. In `issues` mode, call `gh api --paginate --slurp repos/${REPO}/issues?state=all&per_page=100` (add `&creator=<ticketAuthor>`; `--slurp` gives one array of pages, which `runGh` can parse). Raise `runGh`'s `maxBuffer` to 64 MB, as `commandLines` in `packages/ci/src/pulls.ts` does: the default 1 MiB is smaller than this listing. Drop pull requests, gates (`gate:` label or `G-###` title) and issues not opened by `ticketAuthor`: the repo is public.
  4. Map each issue to a `TicketCard`:
     - `id`: `T-###` from the title, else `T-<issue number>`. `title`: without that prefix.
     - `status`: closed → `done`; else by label `status:ready` → `queue`, or `backlog` while an issue it is blocked by is open (`repos/${REPO}/issues/<n>/dependencies/blocked_by`, called for `status:ready` issues only); `status:in-progress`, `status:blocked`, `status:gated`; anything else open → `backlog`.
     - `priority`, `complexityTier`: the `priority:` and `tier:` labels, else null.
     - `blockedOn`: the open blockers' ids, joined with commas, else null. `branch`, `scopeExcerpt`, `gatedOn`: from the body through `parseAllFields`, as for files.
     - `path`: the issue's `html_url`. The dashboard shows no link today, so this only fills the field; adding one is a visual change and out of scope.
  5. `TicketCardSchema` doesn't change shape. Correct its comment and the router's, which say cards come only from ticket files.

**Reuse map:**
  - field parsing → `parseAllFields`, `singleLineValue`, `scopeExcerptValue` in `board.service.ts`
  - config → `parseBudgetConfig` in the new `packages/core/src/usage-capture/budget-config.ts`
  - label and id rules → the same as `packages/ci/src/issues.ts`. Product code can't import `packages/ci` (boundary guard), so the few lines are repeated; say so in one comment

**New abstractions allowed:** `packages/core/src/usage-capture/budget-config.ts` (moved code only); one function that maps an issue to a card, one that fetches issue pages (both in `board.service.ts`)

**Files in scope:**
  - packages/core/src/services/board.service.ts
  - packages/core/src/services/board.service.test.ts
  - packages/shared/src/validators/board.ts
  - apps/server/src/routers/board.ts
  - packages/core/src/usage-capture/budget-config.ts
  - packages/core/src/usage-capture/budget-guard.ts
  - knip-baseline.json

**Tests:** one issue per status lands in its column; two pages return every card; a pull request, a gate and another login's issue are left out; an invalid `budget.json` throws; the real `runGh`, with a `gh` script on `PATH` that prints more than 1 MiB of JSON, returns it all. All fail before and pass after. A `budget.json` with `ticketSource: "files"` reads ticket files. Existing board and budget tests pass unedited. By hand, with the output in the report: build the server, start `dist/main.js` against the lane database, and see it stay up and answer `/health`.

**Risk:** routine — nothing changes until the cutover (T-253).

**Agent:** Sonnet
