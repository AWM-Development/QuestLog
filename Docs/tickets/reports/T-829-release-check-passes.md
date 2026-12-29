# T-829 — The real-API release check passes, and a failure is seen

**Outcome:** shipped
**Branch:** fix/m-autopilot/t-829-release-check-passes
**Diff:** 10 files (see the PR)
**Complexity tier:** none named in the ticket
**Strategy-gate flag:** no

The release check passed for the first time, on this branch at `8b781bb3`: [run 52600006347](https://github.com/AWM-Development/QuestLog/actions/runs/52600006347).

## What shipped

- The release check tests the commit its run was started on, fails when the Voyage key is empty instead of passing with every test skipped, and prints why a request failed.
- The morning report lists a failed check on `main`'s head commit, or a release check with no run there, and says unknown with the reason when it can't read them.
- The mandate offers a release only with a passing run on the commit it would release.

## Test evidence

Red first (commit `ed9ea534`):

```
Test Files  1 failed (1)
     Tests  16 failed | 66 passed (82)
```

After the code, `morning-facts` and `write-shift-record`:

```
Test Files  2 passed (2)
     Tests  170 passed (170)
```

`pnpm lint`, `pnpm typecheck`, `pnpm build`:

```
lint: pass (10 of 10 tasks)
typecheck: pass (10 of 10 tasks)
build: pass (4 of 4 tasks)
```

`turbo run test --force`, with `packages/core` run on its own because the first failure stopped it:

```
ui: pass (50)
mcp-stdio: pass (7)
observability-dashboard: pass (79)
server: pass (360)
web: pass (321)
observability: pass (66)
mcp: pass (263)
core: pass (978)
ci: fail (1624 passed, 3 failed of 1627)
```

The three failures on this Mac, none in a file this branch changes:

- Two "keeps a pruned worktree's stack" tests in `lane-databases.test.ts`, which fail on `develop` too (`T-848`).
- "gives up on a hung git after the limit" in `executor-env-preflight.test.ts`, a timeout under load. Its file passed alone afterwards (56 of 56).

## Exit condition check

- All tests green, typecheck clean, lint clean: lint and typecheck yes; tests as above, with CI on the PR as the clean-machine check.
- A passing run on `develop`: passed on this branch ([run 52600006347](https://github.com/AWM-Development/QuestLog/actions/runs/52600006347)), with both real-API tests run and none skipped. The orchestrator runs it on `develop` after the merge. Two earlier runs failed: the run on `develop` (52567379677) and the run on this branch (52567714191). Run 52567714191 showed the vendor's rate limit (HTTP 429, 3 requests a minute). Run 52567379677 showed only `expected 500 to be 200`, so the same cause there is inferred. The two test files send five requests within seconds. The limit was raised at the vendor; no test was weakened and no retry or pause added.
- A test, failing first: a failed check on `main` shows under Problems, and an unreadable one as unknown: met, in `morning-facts.test.ts`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The first run showed only `expected 500 to be 200`, so a second run was spent printing the response body to learn the cause. Docker had no network address pool left for the worktree's stack, so the test database ran as one container on the default bridge.

**Retry log:** 1 retry, environment_setup (the migrate commands were first run unsplit under zsh).

## Anything Alex must decide

None.
