# T-205 — Separate test databases for each lane and package

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-205-database-per-lane
**Diff:** test database naming, three scripts and one hook, test timeouts, docs
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

A cloud worktree gets its own test database names on the shared Postgres, `scripts/provision-lane-db.sh` creates them, and reaping drops them. `apps/server` has its own observability test database.

## Test evidence

`pnpm build`, `pnpm lint` and `pnpm typecheck` exited 0. `pnpm turbo test --force --continue`, started in two worktrees at once; both exited 0 with these totals in each:

```
core                    Test Files  39 passed (39)   Tests  624 passed (624)
server                  Test Files  19 passed (19)   Tests  218 passed (218)
observability           Test Files  11 passed (11)   Tests   54 passed (54)
mcp                     Test Files  34 passed (34)   Tests  187 passed (187)
mcp-stdio               Test Files   2 passed (2)    Tests    5 passed (5)
ci                      Test Files  14 passed (14)   Tests  424 passed (424)
web                     Test Files  46 passed (46)   Tests  262 passed (262)
observability-dashboard Test Files  15 passed (15)   Tests   77 passed (77)
 Tasks:    8 successful, 8 total
```

After rebasing on T-204 and T-218, one worktree, `pnpm turbo test --force --continue` exited 0: `observability` 55 passed, `ci` 489 passed, the rest unchanged.

Server and observability, started as two processes together:

```
run 1: server=0  Tests 218 passed (218) | observability=0  Tests 54 passed (54)
run 2: server=0  Tests 218 passed (218) | observability=0  Tests 54 passed (54)
run 3: server=0  Tests 218 passed (218) | observability=0  Tests 54 passed (54)
run 4: server=0  Tests 218 passed (218) | observability=0  Tests 54 passed (54)
run 5: server=0  Tests 218 passed (218) | observability=0  Tests 54 passed (54)
```

Red first: the new shell tests in `packages/ci` failed before the scripts changed, and `test-db-url.test.ts` against develop's `test-db-url.ts`:

```
      Tests  8 failed | 27 passed (35)
```

`pnpm --filter @questlog/web test:ui`, local Docker path:

```
  ✓  1 e2e/sources.e2e.ts:66:2 › sources page at 375px (1.5s)
  ✓  2 e2e/sources.e2e.ts:66:2 › sources page at 768px (801ms)
  ✓  3 e2e/sources.e2e.ts:66:2 › sources page at 1280px (863ms)
  ✓  4 e2e/sources.e2e.ts:102:1 › production bundle holds no access token (4.7s)
  4 passed (13.3s)
```

## Exit condition check

- Tests, typecheck, lint: above.
- Two worktrees on one Postgres: simulated with one container on port 7799 and `CLAUDE_CODE_REMOTE=true`. Both worktrees ran `provision-lane-db.sh`, then `core`, `server`, `observability` and `mcp` at once; both passed. `test:ui` passed in both at once (4 tests each). Reaping one dropped its six databases and left the other's.
- Server and observability five times together: above.
- Names and ports for local, cloud and CI: `test-db-url.test.ts`, including agreement with the shell.

Not verified: a real cloud session. `session-db-remote.sh` needs the Linux sandbox and was not run; the preflight's lane names are covered by stubbed tests only.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Most of the time went on timeouts that only appear with two full suites running, on a machine that was also busy with macOS security scans (load average up to 84). Test runs took about 13 minutes against a target of 10. Usage and cost capture skipped, as the lane rules direct.

**Retry log:** 4 retries: 4 environment_setup (timeouts under load).

## Anything Alex must decide

- `EXECUTOR_ROUTINE.md` and the shift instructions do not yet tell a lane to run `provision-lane-db.sh`.
- Whether `provision-lane-db.sh` belongs on the must-approve list beside `db-readiness.sh`.
