# T-221 — Shift record and emailed morning report

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-221-shift-record-and-morning-email
**Diff:** see the PR
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

Each shift now leaves a record written by `scripts/shift-record.sh`, the shift limits count those records (merged or not), and `Docs/tickets/MORNING_REPORT.md` with `scripts/morning-facts.sh` gives the reporter routine its email. The PR also carries three review notes from T-220 (below).

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build`:

```
lint: pass (9 successful, 9 total)
typecheck: pass (9 successful, 9 total)
build: pass (4 successful, 4 total)
```

`pnpm test`:

```
@questlog/mcp-stdio:test:  Test Files  2 passed (2)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  55 passed (55)
@questlog/server:test:  Test Files  20 passed (20)
@questlog/server:test:       Tests  228 passed (228)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/mcp:test:  Test Files  34 passed (34)
@questlog/mcp:test:       Tests  187 passed (187)
@questlog/web:test:  Test Files  46 passed (46)
@questlog/web:test:       Tests  262 passed (262)
@questlog/core:test:  Test Files  41 passed (41)
@questlog/core:test:       Tests  737 passed (737)
@questlog/ci:test:  Test Files  25 passed (25)
@questlog/ci:test:       Tests  769 passed (769)
```

Guards:

```
✅ Dead-code guard passed — no new findings (75 in knip-baseline.json).
✅ Duplicate guard passed — no new duplicated blocks (554 files).
✅ Boundary guard passed — 520 files, no forbidden import.
```

Red before green: 3 failing in `budget-guard.test.ts` (limits from records, spend by ticket); the writer and gatherer suites failing on missing modules; 4 writer tests failing before the `## For Alex` block; 6 failing for the ticket-number forms; 1 for the PR title given to the must-approve guard.

## Exit condition check

- Tests, typecheck, lint: above.
- A record from a full shift, a crashed one and one that never started: `write-shift-record.test.ts`.
- Limits across merged and unmerged records: `shift-record.test.ts`, and through the real `start-shift.sh` in `start-shift-sh.test.ts`.
- The gatherer with fixtures: `morning-facts.test.ts`.
- No personal email address in the changed files: `git grep` for common mail domains found none.
- Sample emails: below. They were written by hand, following `MORNING_REPORT.md`, from the gatherer's output; the reporter routine has not run.

### Sample 1: fixture data

> Subject: QuestLog 2026-12-24: 5 need you, 1 shipped
>
> A security finding was flagged: ask me in a session.
>
> **Needs you**
> - Merge in this order: #9, #11. First #9 (the plans), then re-run ALL checks on each ticket PR (`gh run rerun 501`, `gh run rerun 502`), add `alex-approved` where `human-list` holds one, merge, and merge the record PR last.
> - G-003: should we do G-003? https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/G-003-c.md
> - G-002, G-004: same shape, and 1 more.
> - #11 is ready to merge: https://github.com/o/r/pull/11
> - #9 is yours to merge: https://github.com/o/r/pull/9
> - PR #14 is yours to review (not opened by you): https://github.com/o/r/pull/14
>
> **Shipped**
> - Search is faster. https://github.com/o/r/pull/10
>
> **Unfinished**
> - #13 is a draft: the next shift resumes it.
> - #15 failed review: the next shift fixes or closes it.
>
> **Problems**
> - Reverted: #12. Blocked: T-003.
>
> **Numbers**
> 1 ticket merged of 3 started, 90 minutes, $7.50 of $15 (USD-equivalent), 1 revert, 1 bug filed.

### Sample 2: the same repo state with no record

> Subject: QuestLog 2026-12-24: no shift record
>
> There is no shift record for last night. A shift left the branch `chore/shift-20261224T120000Z-cd34-plans` and never closed.
>
> **Needs you**
> - G-003, G-002, G-004, and 1 more.
> - #11 ready to merge; #9 yours to merge; PR #14 yours to review.
>
> **Shipped**
> - Search is faster.
>
> **Unfinished**
> - #13 draft, #15 failed review.
>
> **Numbers**
> 1 ticket merged. Minutes and spend unknown.

### Sample 3: today's real repo state (2026-12-24)

> Subject: QuestLog 2026-12-24: no shift record
>
> There is no shift record for last night, and no shift branch was left behind.
>
> **Needs you**
> - #358 (role skills) needs your approval label: https://github.com/AWM-Development/QuestLog/pull/358
> - G-052: should the two web apps share one set of UI conventions? https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/G-052-shared-ui-convention-methodology.md
> - G-051: should the observability dashboard be hosted? https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/G-051-observability-dashboard-deploy.md
> - G-054: should the 2,000-character entity text cap change? https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/G-054-entity-text-cap-post-hierarchy.md
> - And 5 more strategy docs.
>
> **Shipped**
> - `/health` now says which commit is running. https://github.com/AWM-Development/QuestLog/pull/367
> - The night shift exists: one orchestrator picks tickets, runs implementers and reviewers within time and budget. https://github.com/AWM-Development/QuestLog/pull/365
> - The rest is internal: CI guards, test isolation, the plan format and the shift's limits (25 PRs merged in all).
>
> **Numbers**
> 25 ticket and other PRs merged, 0 reverts, 0 bugs filed. No shift, so no minutes or spend.

## Review fixes on the PR

- The plans and record branch names come from one constant the routine is tested against.
- A PR is offered for merging only when a `Reviewed commit: <sha>` verdict (or `Ready to merge: <sha>`) names its head and its checks are green apart from the must-approve guard. `reviewer.md` now asks for that line, so comments written before it count as no review.
- Failed reads show as unknown, unpriced spend is null, and merges outside the shift are listed as merged by day.
- The record script after the deadline is checked against the develop commit pinned at shift start, and must be the whole command.
- Started shifts are also noted beside the pins, so deleting a record branch doesn't drop a shift from the limits.
- An unreadable record found only on a branch a day old or more is warned about instead of stopping shifts.

Red before green: 21 failing in the two `packages/ci` suites and 18 in `usage-capture`. After: `@questlog/ci` 785 passed, `@questlog/core` 760 passed.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Most of the time went into the work itself. T-220 changed under the branch (worktree and record branch names), and develop moved twice, so three merges needed conflicts resolved. No usage or cost capture for this run.

Retries: 2, both `mechanical_lint_typecheck` or `environment_setup` (a dead-code finding and a formatter pass; one git-heavy test over the 5 s default under full load).

## Anything Alex must decide

- The shift hook now lets one more command run after the deadline: `bash scripts/shift-record.sh`, from the primary checkout only. Without it no script could write the record late.
- The records and morning facts need `gh` and `node_modules` in the reporter routine's environment, not only Gmail.
- Creating the routine and connecting mail are still yours; the prompt is in the mandate's appendix.

## Review notes from T-220, included here

- `merge-pr.ts` passes the PR's title to the must-approve guard.
- The guard reads a ticket number from the branch or title however it is written, and holds if any named ticket is P0 on the base. The PR body is not read.
- In a trial, the record's `## For Alex` block says to re-run all checks with `gh run rerun <run-id>`; the script fills the ids, and the morning report repeats the block.
