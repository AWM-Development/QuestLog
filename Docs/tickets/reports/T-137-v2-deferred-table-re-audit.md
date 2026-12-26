# T-137 — Re-audit the "Deferred to v2" table

**Outcome:** shipped
**Branch:** chore/m-audit/t-137-v2-deferred-table-re-audit
**Diff:** 2 files (the milestone table and this report)
**Complexity tier:** D
**Strategy-gate flag:** no

## What shipped

Every row of the "Deferred to v2" table now says what shipped in another form and what is still unbuilt. Rows 10–19 are split, and the "due a full re-audit" sentence is gone. No deferral changed.

## Test evidence

Docs only, so no lint, typecheck or test run. `grep -c "full re-audit" Docs/milestones/MILESTONES_V1_MCP.md` prints `0`. Guard output is in the PR description.

## Exit condition check

- Every row checked against code and milestone docs: the PR description has a line per row.
- Caveat removed: the grep above.
- Tests, typecheck, lint: not run (docs only); CI runs them on the PR.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass. The work was reading code to confirm each claim.

**Retry log:** 0 retries.

## Anything Alex must decide

The rail's "Combat tracker" link points to `campaign/:id/combat`, which `apps/web/src/router.tsx` does not define. It may deserve a bug ticket.
