# T-244 — A second UI test run can still replace the first one's database

**Outcome:** shipped
**Branch:** fix/m-bug/t-244-ui-test-run-lock
**Diff:** 5 files changed (`seed.ts`, `apps/web/package.json`, the T-230 note, changelog, this report)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`test:ui` is now one process, `apps/web/e2e/seed.ts`, which holds a Postgres advisory lock from before the database is dropped until Playwright exits. A second run in the same worktree exits 1 with a message before any `DROP`.

## Test evidence

No test tier covers `seed.ts`, so the cases were run for real (cloud session, `CLAUDE_CODE_REMOTE=true`).

Red, on the unchanged code, second run 1s after the first: its log starts `DROP DATABASE` / `CREATE DATABASE`, and it stops only later on `Port 17507 is already in use`.

Green:

```
== 1. second run 1s after the first
B exit=1 after 1.887394751s
A exit=0
A:   16 passed (50.2s)
B DROP lines: 0
A UI test run is already under way in this worktree. Wait for it to end, or stop it.
== 1b. lock held past the idle timeout, second run at 30s
15s: [23967|idle in transaction|00:00:13.156382]
30s: [23967|idle in transaction|00:00:28.228148]
second exit=1 DROP lines: 0
first exit=0   16 passed (48.5s)
== 2. kill -9 midway
passed so far: 8
locks after kill: []; left running: tsx src/main.ts, vite
next, leftovers up: exit=1
ERROR:  database "questlog_test_web_lane_8cad7296" is being accessed by other users
DETAIL:  There are 2 other sessions using the database.
next, leftovers stopped: exit=0   16 passed (44.9s)
== 3. failing UI test, with extra arguments (-- --trace off zz-fail; temporary test, removed)
exit=1
  1 failed
== 4. stop: group-INT (Ctrl-C)
locks: []; left running: 0
  2 interrupted
  7 did not run
  7 passed (20.3s)
== 4. stop: seed-TERM (kill of the tsx process)
locks: []; left running: 0
  2 interrupted
  6 did not run
  8 passed (20.8s)
```

Web package:

```
typecheck: tsc --noEmit (exit 0)
lint: Checked 166 files. No fixes applied.
build: Tasks: 2 successful, 2 total
test: Test Files 48 passed (48), Tests 321 passed (321)
```

`e2e/` is outside the package's `tsconfig.json`; `seed.ts` was also typechecked once with a temporary config (exit 0).

## Exit condition check

- Tests, typecheck, lint: above, for the web package. The full suite is left to CI.
- Second run right after the first: case 1.
- Killed run: case 2. A killed run can leave its API and Vite server running, and they have to be stopped first, as the plan says.

**Not run:** the Docker path (local machines and the CI UI workflow from T-245), since this session has no Docker daemon. Its branch of `seed.ts` was exercised with `CLAUDE_CODE_REMOTE` unset and a stand-in `docker` script that forwards `psql` to the local Postgres: `compose up -d`, the readiness wait, the lock, `DROP`, `CREATE`, 16 passed, and a second run refused after the readiness wait. `docker compose` itself was only read through.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's steps worked as written, except that a blocking child process was not enough for the Playwright step: on Ctrl-C `tsx` killed the busy seed process, which freed the lock early and left both web servers running. Making the step asynchronous then exposed the pnpm wrapper's `SIGTERM`. A leftover API from a debugging run also spoiled one full pass of the checks, which was rerun.

**Retry log:** 2 retries, both `genuine_bug_caught_by_test` (the Ctrl-C check), 1 `environment_setup` (leftover API).

## Anything Alex must decide

Approval to merge: `test:ui` is a `package.json` script, a factory control.
