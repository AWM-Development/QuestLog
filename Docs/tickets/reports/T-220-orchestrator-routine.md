# T-220 — Orchestrator routine and agents

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-220-orchestrator-routine
**Diff:** see the PR
**Complexity tier:** L
**Strategy-gate flag:** no

## What shipped

The nightly routine is now the night-shift loop, with `scripts/start-shift.sh` to start a shift, pick tickets and record them, `implementer` and `orchestrator` agents, and a hook that lets a late shift open, edit and comment on a PR by REST.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build`:

```
lint:      Tasks:    9 successful, 9 total
typecheck: Tasks:    9 successful, 9 total
build:     Tasks:    4 successful, 4 total
```

`pnpm test`:

```
@questlog/mcp-stdio:test:  Test Files  2 passed (2)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/web:test:  Test Files  46 passed (46)
@questlog/web:test:       Tests  262 passed (262)
@questlog/server:test:  Test Files  19 passed (19)
@questlog/server:test:       Tests  218 passed (218)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  55 passed (55)
@questlog/core:test:  Test Files  40 passed (40)
@questlog/core:test:       Tests  688 passed (688)
@questlog/mcp:test:  Test Files  34 passed (34)
@questlog/mcp:test:       Tests  187 passed (187)
@questlog/ci:test:  Test Files  20 passed (20)
@questlog/ci:test:       Tests  588 passed (588)
 Tasks:    8 successful, 8 total
```

Red first: the picker tests against a stub (31 failed), and the REST handover tests against the old hook (10 failed, 172 passed). The `start-shift` tests were written together with the code, so they have no red run.

`scripts/start-shift.sh --dry-run` on the real queue (no file changed; the T-220 entries are this branch itself):

```
mode: trial
limits: 1 lane, 15 USD, 4 tickets, 120 minutes (2 shifts a day, 5h apart)
BUDGET_OK 0.00/15 USD, 0/4 tickets, mode trial
pick  T-175  P1  sonnet  monster stat-block columns on entities
      files: packages/core/src/db/schema/tables.ts, packages/core/src/db/schema/schema.test.ts, packages/core/src/services/entity.service.ts, packages/shared/src/validators/entity.ts, packages/mcp/src/tools/create-entity.ts, packages/mcp/src/content/tool-descriptions.ts
      plan: none yet, write it before launching
pick  T-180  P1  sonnet  Split IMPLEMENTATION_NOTES.md into topic files
      files: Docs/IMPLEMENTATION_NOTES.md, .claude/skills/archive-implementation-notes/SKILL.md
      plan: none yet, write it before launching
pick  T-182  P1  sonnet  `packages/observability/src/cli.ts` never loads `.env`, silently no-op'ing local ingestion
      files: packages/observability/src/cli.ts, packages/observability/src/db/migrate.ts, packages/observability/src/db/index.ts, packages/observability/src/cli.test.ts
      plan: none yet, write it before launching
pick  T-230  P1  sonnet  Sources page: readable text and accessible status
      files: apps/web/e2e/sources.e2e.ts, apps/web/e2e/seed.ts, apps/web/src/index.css, apps/web/src/features/sources/components/library/SourceListItem.tsx, apps/web/src/features/sources/components/library/SuggestedEntities.tsx
      plan: none yet, write it before launching
skip  T-184  P0: runs only when Alex names it
skip  T-188  blocked on T-184
skip  T-189  blocked on T-184
skip  T-039  marked not eligible for unattended runs
skip  T-040  marked not eligible for unattended runs
skip  T-176  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-177  blocked on T-175, T-176
skip  T-178  blocked on T-177
skip  T-185  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-186  blocked on T-185
skip  T-187  blocked on T-185, T-178
skip  T-190  shares packages/mcp/src/content/tool-descriptions.ts with T-175
skip  T-200  shares packages/core/src/services/entity.service.ts with T-175
skip  T-207  marked not eligible for unattended runs
skip  T-217  open PR #364: unfinished work
skip  T-220  branch feat/m-autopilot/t-220-orchestrator-routine has no open PR: unfinished work
skip  T-221  blocked on T-220
skip  T-223  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-224  blocked on T-223
skip  T-228  shares Docs/DEPLOY_SETUP_CHECKLIST.md with T-220
skip  T-229  blocked on T-220
skip  T-051  over the ticket cap (room for 4)
skip  T-063  shares Docs/IMPLEMENTATION_NOTES.md with T-180
skip  T-091  over the ticket cap (room for 4)
skip  T-097  shares Docs/IMPLEMENTATION_NOTES.md with T-180
skip  T-126  shares Docs/tickets/COMMANDS.md with T-220
skip  T-133  shares Docs/tickets/TICKET_SPEC.md with PR #364
skip  T-135  over the ticket cap (room for 4)
skip  T-137  over the ticket cap (room for 4)
skip  T-148  shares Docs/tickets/EXECUTOR_ROUTINE.md with T-220
skip  T-150  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-151  shares packages/core/src/services/entity.service.ts with T-175
skip  T-166  shares Docs/tickets/TICKET_SPEC.md with PR #364
skip  T-167  blocked on T-166
skip  T-168  over the ticket cap (room for 4)
skip  T-169  blocked on T-168
skip  T-181  blocked on T-180
skip  T-191  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-201  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-202  blocked on T-201
skip  T-203  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-222  shares Docs/tickets/BLOCKED_TEMPLATE.md with T-220
skip  T-226  shares packages/core/src/db/schema/tables.ts with T-175
skip  T-231  over the ticket cap (room for 4)
skip  T-232  shares packages/mcp/src/content/tool-descriptions.ts with T-175
```

## Exit condition check

- Tests, typecheck, lint: above.
- Dry run prints picks, overlap skips and plans, and changes nothing: above. No ticket on `develop` has a plan yet, so each pick says so.
- Routine under half its length: 97 lines and about 1,200 words, from 201 lines and about 6,900 words.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped. The first two ways of spotting a migration ticket (matching the word) gave false skips on the real queue, so it now goes by file paths.

**Retry log:** 3: 2 `genuine_bug_caught_by_test` or dry run (migration matching, a wrong test expectation), 1 `mechanical_lint_typecheck` (formatting, dead-code entry points).

## Anything Alex must decide

- This changes the factory's controls, so Alex merges it, after T-217 (PR 364). `packages/ci/src/plan-scope.ts` and its test are copied unchanged from that branch.
- In a trial no plan reaches `develop` until Alex merges the plans PR, so CI does not hold ticket PRs to their plan. The reviewer does. Merge the plans PR first, then re-run each ticket PR's guards.
- No shift writes a usage artifact, so the shifts-per-day cap and the five-hour gap are not enforced, and per-ticket cost capture has stopped. T-221 is the place to fix it.
- T-148 edits sections of the old routine that no longer exist: archive it.
