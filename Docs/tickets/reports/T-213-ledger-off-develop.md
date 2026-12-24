# T-213 — Stop the ledger pushing to develop

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-213-ledger-off-develop
**Diff:** see the PR
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

The merge ledger lives on a data-only `ticket-ledger` branch. The workflow, executor routine and diff-stat sync use it, and the file is gone from `develop`. `develop` now requires pull requests, so the old direct push was failing.

## Test evidence

Reader tests, rerun before merging:

```
 ✓ src/diff-stat-sync-ledger.test.ts > readLedger > reads the ledger from origin's ticket-ledger branch 1862ms
 ✓ src/diff-stat-sync-ledger.test.ts > readLedger > returns no entries when the branch is missing 1101ms
 ✓ src/diff-stat-sync-ledger.test.ts > readLedger > returns no entries when the branch has no ledger file 1878ms

 Test Files  1 passed (1)
      Tests  3 passed (3)
```

Reader tests failed 3/3 before the change. After it:

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
observability   Test Files 11 passed (11), Tests 54 passed (54)
actionlint      clean
```

The workflow's own shell steps, run against a scratch bare repository (abridged):

```
=== run: T-901 (branch on origin: 0)
created=true changed=true    -> [new branch] HEAD -> ticket-ledger
=== run: T-902 (branch on origin: 1)
created=false changed=true   -> 396cb7b..b6cdae8  HEAD -> ticket-ledger
=== run: T-902 (branch on origin: 1)
created=false changed=false  -> nothing to push
develop commits: 1
entries: seed=65 ledger=67
```

## Exit condition check

- Tests, typecheck, lint: above.
- `git grep "skip ci" .github`: no matches.
- Reader tests: `diff-stat-sync-ledger.test.ts` (present, missing branch, missing file).
- Deferred: the first merge after this one writes the ledger without a commit on `develop`.

## Reviewer verdict

PASS. The orchestrator read the workflow and reader changes: ledger commits only reach `ticket-ledger`, and a failed lookup is not treated as a missing branch.

## Efficiency notes

0 retries on the implementation. Usage/cost capture skipped.

## Anything Alex must decide

- Keep `ticket-ledger` free of pull-request rules.
- T-081, T-082 and T-095 (early August) also have no ledger entry. They predate this failure and were not backfilled.
