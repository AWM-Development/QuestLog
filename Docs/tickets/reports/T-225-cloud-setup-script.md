# T-225 — Cloud environment setup script, timed

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-225-cloud-setup-script
**Diff:** about 12 files changed
**Complexity tier:** M (from the ticket)
**Strategy-gate flag:** no (from the ticket)

## What shipped

`scripts/cloud-setup.sh` does the slow installs and prints their seconds. The remote hook calls it only when something is missing and otherwise just starts and migrates Postgres. `EXECUTOR_ROUTINE.md` has the line to paste and the re-test, which compares the setup time the hook prints in two new sessions. The pgvector tag is checked against the commit pinned in `docker-compose.yml`.

## Test evidence

Red, with the two new scripts empty (`vitest run src/cloud-setup.test.ts` in `packages/ci`):

```
 Test Files  1 failed (1)
      Tests  13 failed | 2 passed (15)
```

Green (`pnpm --filter @questlog/ci test`, then lines from `vitest run src/cloud-setup.test.ts`):

```
 ✓ src/cloud-setup.test.ts (15 tests)
   ✓ scripts/cloud-setup.sh > runs pgvector and Playwright at the same time, with one apt user
   ✓ scripts/cloud-setup.sh > installs nothing on a second run
   ✓ scripts/cloud-setup.sh > names a failed part, shows the end of its log and exits non-zero
 Test Files  11 passed (11)
      Tests  376 passed (376)
```

Real run in `ubuntu:24.04`, arm64, 4 CPUs:

```
cloud-setup: apt: installed in 46s
cloud-setup: pgvector: installed in 4s
cloud-setup: total 50s
second run: cloud-setup: total 0s
with a playwright@1.66.1 lockfile entry: cloud-setup: playwright: installed in 35s
```

Emulated x86_64: apt 103s, Playwright 61s; the pgvector build hit a GCC internal error that the hook's previous command hits too (41s without `-j`). See `Docs/implementation-notes.d/T-225.md`.

## Exit condition check

- Stubbed-installer test for timing lines and a failing part: `packages/ci/src/cloud-setup.test.ts`.
- Second run installs nothing: same file, and the real run above.
- Review changes, red then green (`vitest run src/cloud-setup.test.ts`): `Tests  11 failed | 11 passed (22)` before, all passing after (`✓ src/cloud-setup.test.ts`).
- Under five minutes on a fresh cloud environment: deferred to Alex's re-test. Not measured there.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped. `pnpm turbo lint typecheck build`: 22 of 22 tasks. Only `packages/ci` tests ran; no database was started. Retries: 1 mechanical (two assertions in the new hook tests).

## Anything Alex must decide

- This PR is on the must-approve list (`factory-controls`: hooks, `EXECUTOR_ROUTINE.md`, CI tests).
- Paste the line in `EXECUTOR_ROUTINE.md` into the environment's setup field and run the re-test. The `/home/user/QuestLog` path and the setup step's working directory are not documented.
- Before or with `T-206`, allow `cdn.playwright.dev` in the environment, or the setup step will fail on the browser download.
