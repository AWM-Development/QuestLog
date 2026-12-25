# T-241 — A review comment with a footer counts as no review

**Outcome:** shipped
**Branch:** chore/night-shift-wrapup (done with the night shift wrap-up work, not on the ticket's own branch)
**Diff:** `packages/ci/src/pr-readiness.ts` and its test
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

A review verdict above a cloud session's footer is read as it is without the footer.

## Test evidence

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
ci    Test Files  27 passed (27)   Tests  1075 passed (1075)
core  Test Files  41 passed (41)   Tests  786 passed (786)
```

## Exit condition check

- Footered `PASS`, `PASS-WITH-NOTES` and `FAIL` read as without it, sha included: "readiness, a verdict above the cloud footer" in `pr-readiness.test.ts`.
- A verdict followed by other text doesn't pass: same block. A `FAIL` followed by other text now counts as failed, which is stricter than "doesn't count".
- A footered pass held only by the must-approve check gives `ready: true, held: true`: same block.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The footer fix itself also landed through the trial-mode PR (#383) while this branch was open; one copy is kept. No retries for this ticket. Usage and cost capture skipped.

## Anything Alex must decide

None.
