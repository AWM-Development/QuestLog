# T-674 — Wiki pages: how the pipeline works

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-674-wiki-pipeline-pages
**Diff:** 5 new wiki pages, 2 edited wiki files, 1 line in the notes index, 24 fragments moved unchanged, changelog and this report
**Complexity tier:** none set (docs only)
**Strategy-gate flag:** yes (G-061, resolved)

## What shipped

Five wiki pages say how the pipeline works today: Night-shift, Tickets-and-gates, Review-and-merging, CI-checks and Reports-and-audit. This is the first half of the ticket; `Docs/implementation-notes/pipeline-executor.md` is untouched and left to T-804.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build` succeeded, all replayed from the Turbo cache (a docs-only change has the same task hashes). `packages/ci`, which holds the wiki link check and the write-obligation test, ran in full:

```
 ✓ src/publish-wiki.test.ts (20 tests)
 ✓ src/write-obligation.test.ts (8 tests)
 Test Files  36 passed (36)
      Tests  1428 passed (1428)
```

The other packages' tests were not run here; CI runs them.

## Exit condition check

- Tests, typecheck, lint: above.
- Every `## ` heading in the source files is listed below. Each file has one.
- Every id in a kept source's heading or file name is found by `grep -rn "<id>" Docs/wiki/`: checked for all 20 ticket ids, G-059 and G-061.
- Links in `Home.md` and `_Sidebar.md`: `publish-wiki.test.ts`, unedited, passes.
- Sources moved with `git mv`, no line changed: `git diff -M --stat origin/develop` shows each as a rename with 0 changes.

### Sources

| File and heading | Result |
| --- | --- |
| T-212, "One changelog and one notes file per ticket" | Kept: CI-checks. Dropped: the line about the T-180 topic split, which has since happened |
| T-217, "Duplicate, boundary and plan-scope checks" | Kept: CI-checks. The replay figures are summarised |
| T-218, "Merging and watching dev" | Kept: Review-and-merging. Dropped: dev not saying its commit, and the smoke failure from dev not being deployed (drift 1); an added job blocking the script (drift 2). Its last point, that any failed check on the commit refuses the merge, is on Review-and-merging |
| T-220, "The shift loop" | Kept: Night-shift, CI-checks. Dropped: usage not counted between shifts (drift 3); marking a draft ready, which the implementer definition owns |
| T-221, "Shift record and morning report" | Kept: Night-shift, Reports-and-audit. Corrected: what "ready" means (drift 4). Dropped: a detail of the hook's check, left to the code; a deleted record branch still counting on the same machine, not needed to work with the pipeline |
| T-246, "Tickets read from GitHub issues" | Kept: Tickets-and-gates. Dropped: the 2026-12-25 probe output and "no such labels exist yet" |
| T-247, "ticket import: what GitHub state it trusts" | Kept in one sentence: Tickets-and-gates. Dropped: the import's matching and dating rules, since it is never run again |
| T-248, "what the picker takes from an issue" | Kept: Tickets-and-gates |
| T-249, "what the guards take from issues" | Kept: CI-checks. Dropped: the optional-dependency default, plain from the code; the shift budget code on the must-approve list, which the mandate states |
| T-250, "reading issues for the report and the shift record" | Kept: Tickets-and-gates. Dropped: type details plain from the code; the merge ledger needing no change |
| T-251, "the board reads issues" | Kept: Tickets-and-gates |
| T-252, "Where a blocked report goes with issues" | Kept: Tickets-and-gates |
| T-253, "The move to GitHub issues" | Kept: Tickets-and-gates. Dropped: the one-time label runs and how to go back |
| T-258, "what the shift record may quote from a failed issue read" | Kept: Tickets-and-gates, corrected (drift 5) |
| T-261, "Why a read failed" | Kept: Tickets-and-gates |
| T-682, "/quality-audit" | Kept: Reports-and-audit |
| T-683, "the Sunday audit routine" | Kept: Reports-and-audit. Dropped: which audit file is on the must-approve list, not needed to work with the pipeline |
| T-693, "A PR waiting for approval is not a failed run" | Kept: Review-and-merging |
| T-735, "Reports and the merge script share one approval check" | Kept: Review-and-merging, Reports-and-audit, and how a failed guard is quoted on Tickets-and-gates. Dropped: the hook's judging rule, covered on Night-shift; a note about test fixtures |
| T-788, "quality-audit worktree chain and not-planned skips" | Kept: Reports-and-audit. Dropped: the search matching the ticket spec, plain from the command |
| g-059, "GitHub issues are the ticket source" | Kept: Tickets-and-gates |
| g-061, "The wiki is written in the repo" | Kept: CI-checks |
| narrow-must-approve-list, "A shorter must-approve list" | Kept: Review-and-merging |
| night-shift-wrapup, "how a shift ends" | Kept: Reports-and-audit, Night-shift. The merge after the deadline is stated briefly |

T-680 and T-681 are test tooling and left for T-677.

### Drift found (nothing fixed in code)

1. T-218 says dev doesn't say which commit it runs. `apps/server/src/server.ts:194`: `return { status: "ok", commit: process.env.BUILD_COMMIT || "unknown" };`.
2. T-218 says a PR adding a CI job can't be merged by the script. `packages/ci/src/merge-pr.ts:110`, `missing: EXPECTED_CHECKS.filter(`, requires only listed names, so this holds for a rename, not an addition.
3. T-220 says limits between shifts see only usage artifacts. `packages/core/src/usage-capture/budget-guard.ts`, `earlierShifts`: `readShiftRecords(projectDir)`.
4. T-221 says checks must be green apart from the must-approve guard. `packages/ci/src/pr-readiness.ts`, `readiness`, counts every check, and `.github/workflows/human-list.yml` marks the guard step `continue-on-error: true` (T-693).
5. T-258 says two labels of one kind or a parse error give "no reason given". `packages/ci/src/pulls.ts`, `failureReason`: `if (error instanceof ReadError) return error.message;` and `if (error instanceof SyntaxError) return BAD_JSON;`.
6. T-220 says the scope guard passes a PR whose plan isn't on `develop`. With issues, `packages/ci/src/scope-guard.ts`, `committedPlan`, fails it: `unusable("not on the base branch.")`.
7. Two code comments cite moved fragments: `packages/ci/src/duplicate-guard.ts:12` (T-217) and `packages/core/src/usage-capture/budget-config.ts:3` (T-251). Rewriting citations is T-181.
8. `.github/workflows/ticket-status-ledger.yml` says nightly runs resolve merged tickets from the ledger; no pipeline script or routine reads it now.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass: the notes are short and most of the time went to reading the code behind them. 0 retries.

## Anything Alex must decide

None.
