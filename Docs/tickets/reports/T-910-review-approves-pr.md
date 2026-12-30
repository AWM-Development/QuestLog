# T-910 — A passing review approves the PR

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-910-review-approves-pr
**Diff:** 12 files changed (one of them this report)
**Complexity tier:** not set on the issue body
**Strategy-gate flag:** no

## What shipped

A workflow gives a PR whose head passed review an approval from `github-actions[bot]`, dismisses it when the PR changes, and says in one bot comment why there is none. Nothing that merges reads the approval.

## Test evidence

```
$ pnpm --filter @questlog/ci test
 Test Files  40 passed (40)
      Tests  1866 passed (1866)

$ vitest run review-approval pr-readiness merge-pr
 ✓ src/pr-readiness.test.ts (81 tests)
 ✓ src/merge-pr.test.ts (64 tests)
 ✓ src/review-approval.test.ts (31 tests)
      Tests  176 passed (176)

$ pnpm lint        Tasks: 10 successful, 10 total
$ pnpm typecheck   Tasks: 10 successful, 10 total
$ pnpm build       Tasks: 4 successful, 4 total
```

Red first: `review-approval.test.ts` failed to load, `Failed to load url ./review-approval.js`, before the module existed.

## Exit condition check

- Approved on a passing verdict with every open finding accounted for: `review-approval.test.ts`, "approves the reviewed commit on ..." and the must-approve case.
- Not approved with a blocking finding, an unfiled finding or an older head: "does not approve with ...".
- A push leaves the new head unapproved: "dismisses the approval on a push ...".
- One real PR showing the bot's approval: not done. It can only be done after merge (see below).
- The merge script's and `pr-readiness` tests pass unedited.

## Reviewer verdict

Pending: reviewed on the PR.

## Efficiency notes

Stayed tight: the plan's reuse map was accurate.

**Retry log:** 1 retry, two mistakes in the new test itself (a fixture that did not override the default verdict, and a workflow assertion that matched a comment). 0 on the code.

## Anything Alex must decide

- One-time step, by Alex: Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests". Until it is on, the bot comment says so and merging works as before.
- The live check, one real PR approved and then dismissed by a push, can only be done after merge, and this report should be updated with that PR then.
- Two small differences from the plan's text: after approving, the run re-reads the comments as well as the head, so a FAIL posted mid-run also ends with no approval; and `test-helpers.ts` only gained the fixture's `git` call.
- Known limits, from the plan's design: with no concurrency group, two runs at the same moment could write two bot comments; and a FAIL comment that names no commit does not start the workflow, so an earlier approval of that head stays until the next run.
