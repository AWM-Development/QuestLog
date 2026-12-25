# T-253 — Switch the ticket source to GitHub

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-253-ticket-source-cutover
**Diff:** 54 open ticket and gate files removed; setting, milestone docs, one plan file and two tests changed
**Complexity tier:** M
**Strategy-gate flag:** yes

## What shipped

Tickets and strategy docs are read from GitHub issues. All 252 were imported with Alex's go-ahead, after a rehearsal in a private repository. `Docs/tickets/plans/` holds the plans, and the milestone docs link to GitHub for open work.

## Test evidence

```
packages/ci      Test Files  30 passed (30)   Tests  1240 passed (1240)
packages/core    Test Files  43 passed (43)   Tests  830 passed (830)
apps/server      Test Files  21 passed (21)   Tests  319 passed (319)
packages/mcp     Test Files  34 passed (34)   Tests  214 passed (214)
apps/web         Test Files  47 passed (47)   Tests  293 passed (293)
lint: pass (9 tasks)
typecheck: pass (9 tasks)
```

With the setting flipped and before the fix, `guard-utils.test.ts` failed 1 of 1240: it started the gate guard with no branch name.

## Exit condition check

- **Open issues equal open tickets plus open gates before deletion:** 55 open issues; 47 open tickets and 8 gates.
- **Closed issues cover every file in `done/`:** 197 and 197.
- **Every issue against its file:** a separate script compared title, text, state, close reason, status and priority for all 252, with no difference. 194 merged PRs carry the planned labels and milestones, and all 63 dependencies match. A further dry run planned 0 writes.
- **The dry-run shift picks from issues:** `pick-tickets.ts` on this branch and on `develop` gave the same eight picks in the same order: T-189, T-224, T-257, T-260, T-261, T-262, T-091, T-133. The skips differ only where expected: gates are listed as gates, and T-051 reads "not labelled status:ready" rather than "gated on G-060".

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The import wrote 912 changes in two runs. The first was stopped on purpose after 806, when labelling merged PRs started runs of the must-approve check; the second wrote the other 106. The runs were harmless (see the implementation note).

**Retry log:** 1 retry: `genuine_bug_caught_by_test` (the gate guard's start-up test).

## Anything Alex must decide

- Not checked until this merges: the morning facts and the dashboard board, which read the setting from `develop`.
- 28 tickets and G-050 have no milestone, because their files name no version.
- `Docs/DEPLOY_READINESS.md` and finished tickets still mention old ticket paths. They are records of their time.
