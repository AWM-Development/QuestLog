# T-246 — Read tickets and gates from GitHub issues over REST

Milestone ref: M-AUTOPILOT.30 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: S

Strategy-gate flag: yes

Priority: P0

Branch: feat/m-autopilot/t-246-issue-reads

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-059-github-as-ticket-source.md
  - packages/ci/src/pulls.ts
  - Docs/tickets/TICKET_SPEC.md
  - .claude/rules/testing.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Add `packages/ci/src/issues.ts` beside `pulls.ts`, using `gh api` REST calls only (`gh issue` does not work in cloud shifts): list issues with labels, milestone, author, state and body; read an issue's dependencies.
  2. Map an issue to the fields a ticket has today (id, priority, tier, model, status, gate, blockers). `T-###` in the title wins; otherwise the id is `T-<issue number>`. Pull requests returned by the issues endpoint are dropped.
  3. Add `"ticketSource": "files"` and `"ticketAuthor"` (the repo owner's login) to `Docs/tickets/budget.json`, with one reader for them. Nothing switches on them yet.
  4. Add `scripts/probe-issues.sh`: a read-only check of the list and dependency endpoints that prints what was allowed. Alex runs it once in a cloud session and records the result in this ticket's notes fragment.

Out of scope: Changing the picker, guards, reports or board. Creating or editing issues.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with a fake `gh`, a test maps an issue with each label kind and one `blocked by` dependency to the expected fields
  - a pull request in the listing is not returned as a ticket
  - `ticketSource` is `files` and every existing budget test still passes

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.30), the wrap-up
  files in `AGENTS.md`, and a ticket report.

## Plan

**Goal:** The night shift's scripts can read tickets from GitHub issues, ready for the later switch; nothing uses it yet.

**Steps:**
  1. Failing tests first — new `packages/ci/src/issues.test.ts`. Use a fake `gh` on `PATH` (a small executable script in a temp directory that prints canned JSON by path), so the real `ghList` call is exercised. Never call the network.
  2. Add `packages/ci/src/issues.ts`. `listIssueTickets(repoRoot)` reads `repos/{owner}/{repo}/issues?state=all&per_page=100` through `ghList` (labels, milestone, author, state, `state_reason`, body, and `pull_request` so PRs are dropped). `listBlockers(repoRoot, issueNumber)` reads `repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by`.
  3. Map to fields a ticket has today: `id`, `issueNumber`, `title`, `author`, `priority`, `tier`, `model`, `status`, `gate`, `milestone`, `body`, `state`. The id is `T-###` from the start of the title (as `ticketOf` in `pulls.ts` reads it), otherwise `T-<issue number>`. Blockers map to ids the same way. A missing label gives `undefined`, never a guess; two labels of one kind throw, naming the issue.
  4. Labels are `priority:P0`, `tier:M`, `model:sonnet`, `status:ready`, `gate:strategy` or `gate:design` (kind, colon, value). Define the kinds once, in `issues.ts`, for T-247 to reuse. Record the naming in the implementation note: G-059 leaves it open and no labels exist yet, so it is cheap to change.
  5. Add `"ticketSource": "files"` and `"ticketAuthor": "alexmeyer27"` to `Docs/tickets/budget.json` (the login that opens this repo's PRs; the repo's owner is an organization, which can't open issues). Add both to `BudgetConfig` and check them in `parseBudgetConfig`: `ticketSource` is `files` or `issues`, `ticketAuthor` a non-empty string. That is the one reader. Extend its test, and the shared fixture config in `test-helpers.ts` and any test that writes its own `budget.json`.
  6. Add `packages/ci/src/probe-issues.ts` and `scripts/probe-issues.sh`: read-only, calls `listIssueTickets`, then `listBlockers` on the newest issue or PR number, reads the config, and prints one line per endpoint saying allowed or refused, with the status. A refusal is a result, not a crash. List it in `knip.jsonc` beside the other entries. Run it once in this cloud session and put the output in the PR and the implementation note.

**Reuse map:**
  - REST list calls and the id-from-title rule → `packages/ci/src/pulls.ts` (`ghList`, `ticketOf`)
  - config reader → `parseBudgetConfig` in `packages/core/src/usage-capture/budget-guard.ts`, imported by `packages/ci/src/write-shift-record.ts` the way `probe-issues.ts` should import it
  - script wrapper → `scripts/morning-facts.sh` with `packages/ci/src/morning-facts.ts`
  - temp-directory shell fixtures → `packages/ci/src/start-shift-sh.test.ts`

**New abstractions allowed:** `packages/ci/src/issues.ts` (`IssueTicket`, `listIssueTickets`, `listBlockers`, the label kinds), `packages/ci/src/probe-issues.ts`

**Files in scope:**
  - packages/ci/src/issues.ts
  - packages/ci/src/issues.test.ts
  - packages/ci/src/probe-issues.ts
  - packages/ci/src/pulls.ts
  - packages/ci/src/merge-pr.test.ts
  - packages/ci/src/write-shift-record.test.ts
  - packages/ci/src/start-shift-sh.test.ts
  - packages/core/src/usage-capture/budget-guard.ts
  - packages/core/src/usage-capture/budget-guard.test.ts
  - packages/core/src/usage-capture/test-helpers.ts
  - packages/core/src/usage-capture/start-shift.test.ts
  - packages/core/src/usage-capture/shift-limits.test.ts
  - scripts/probe-issues.sh
  - Docs/tickets/budget.json
  - knip.jsonc
  - knip-baseline.json

**Tests:** the mapping test (each label kind and one `blocked by`), the dropped pull request, the id fallback and the config checks fail first and pass after. Every existing budget test passes.

**Risk:** escalate — P0 and factory controls, so Alex approves the merge.

**Agent:** Sonnet
