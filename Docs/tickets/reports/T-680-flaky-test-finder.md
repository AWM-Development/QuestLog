# T-680 — Find flaky tests by running the suite repeatedly

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-680-flaky-test-finder
**Diff:** 8 files changed, about +1,210/-1 lines
**Complexity tier:** S (the ticket names none)
**Strategy-gate flag:** yes (decided in G-679)

## What shipped

`scripts/find-flaky-tests.sh` runs the default test tier repeatedly and separates flaky tests from broken ones. It reports packages that gave no verdict, and writes `tmp/flaky-tests.json` with each test's median duration.

## Test evidence

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
pnpm dead-code:check  passed, no new findings

 ✓ src/find-flaky-tests.test.ts (20 tests) 21955ms
 Test Files  1 passed (1)
      Tests  20 passed (20)

The real run and Ctrl-C check below were made at a1f8434, before the review fixes.

$ bash scripts/find-flaky-tests.sh --runs 2 --max-minutes 20
run 1 of 2...
run 2 of 2...
2 of 2 runs finished, 3191 tests seen
flaky: 0
broken: 0
crashes: 0
full report: tmp/flaky-tests.json

Ctrl-C (SIGINT to the script's process group, 40 s into a run), exit 1:
run 1 of 2...
interrupted: 0 of 2 runs finished, 0 tests seen
```

No separate `pnpm test`: the real run above ran the suite twice, and CI runs it on the PR.

## Exit condition check

- Tests, typecheck and lint: above.
- One steady, one alternating, one always-failing test: "tells steady, alternating and broken tests apart, with real Vitest".
- Stopped by the time limit: "stops at the time limit and leaves no process running", and "says how many runs finished when stopped early".
- A crashed package: the same real-Vitest test has a package whose config throws, with a leftover passing results file that is not read.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The first real run exited 0 after one run with no report: the runner waited for a `close` event that had already fired, and Vitest's event loop hid it in the tests. A test that runs the finder in its own process reproduces it.

Review then found a failed hook hidden beside a failing test, and an unstarted turbo counted as a finished run; both now have tests.

**Retry log:** 1 retry: 1 genuine_bug_caught_by_test (found by the real run, then pinned by a test).

## Anything Alex must decide

Nothing to decide. For the orchestrator, found and left alone:

- `apps/server/src/routes/web-auth.routes.test.ts`: two "refuses a foreign Origin" test names carry a random UUID, so each run names them differently (4 entries over 2 runs, each seen once). The finder cannot call these flaky or broken, and T-681 to T-684 will see them as new tests every run.
- An unhandled error beside a failing test cannot be told from Vitest's JSON, and neither can a hook-skipped test from `it.skip` in a file that also fails a test. The summary says so for each package with failing tests. Adding Vitest's default reporter to the run and reading its console output might close the first; that changes the plan's command, so it was not done.
