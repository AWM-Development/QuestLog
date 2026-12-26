# T-257 — CI starts the built server

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-257-ci-starts-built-server
**Diff:** `scripts/ci-start-server.sh`, its test, one CI step, and the wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

CI now starts `apps/server/dist/main.js` on a free port, always on this checkout's own test databases, after the test databases are provisioned, waits for `/health` to answer, and stops it. An early exit (any status) or no answer within the time limit fails the job and prints the server's output.

## Test evidence

Red, before the script existed:

```
 Test Files  1 failed (1)
      Tests  7 failed (7)
```

Red again, for the orchestrator's added condition (the two cases that give the script another database address):

```
      Tests  2 failed | 6 passed (8)
```

Green at that point: 8 passed.

After the review's findings. Red for the port check and the two Anthropic variables:

```
      Tests  2 failed | 11 passed (13)
```

The other new cases cover behaviour the script already had, so each was run with its guard removed and failed: `= 200` loosened, curl's time limit raised, the `worktree_port` call removed, each `lane_db_name` call removed (the cloud case), and each of the two traps removed.

Green:

```
 ✓ src/start-built-server.test.ts (13 tests) 18185ms
   ✓ ci-start-server.sh > passes a bundle that answers /health, and stops it  429ms
   ✓ ci-start-server.sh > fails a bundle that exits 0 at startup  335ms
   ✓ ci-start-server.sh > fails a bundle that exits 1 at startup  336ms
   ✓ ci-start-server.sh > fails a bundle that never listens, and stops it  3235ms
   ✓ ci-start-server.sh > fails a bundle that listens but answers 503  3879ms
   ✓ ci-start-server.sh > fails a bundle that listens but never responds  4676ms
   ✓ ci-start-server.sh > stops the server when it is told to stop during startup  424ms
   ✓ ci-start-server.sh > kills a bundle that ignores the request to stop  3577ms
   ✓ ci-start-server.sh > uses its own worktree's databases in a local session  330ms
   ✓ ci-start-server.sh > uses its own worktree's databases in a cloud session  369ms
 Test Files  1 passed (1)
      Tests  13 passed (13)
```

`pnpm lint`, `pnpm typecheck`, `pnpm build` and `actionlint` pass. The full `pnpm test` ran before the database-address change (turbo replayed 7 of its 8 tasks from cache):

```
mcp-stdio 5, observability-dashboard 77, observability 57, mcp 219,
web 293, server 319, core 839, ci 1248 passed
```

After the review's fixes, with `develop` merged in: lint, typecheck, a forced build, `actionlint` and the `@questlog/ci` suite:

```
 Test Files  31 passed (31)
      Tests  1267 passed (1267)
```

Against a fresh real build:

```
ci-start-server: tmp/worktrees/T-257/apps/server/dist/main.js answered /health
```

## Exit condition check

- Tests, typecheck, lint: above.
- Passes on `develop`: this branch changes no server code, and the real build above answered.
- Fails for a bundle that exits 0 and one that never listens, showing output: `packages/ci/src/start-built-server.test.ts`.
- A caller's `DATABASE_URL` is ignored: covered by the same test file, and the real build answered with one set to a made-up host.
- No `.env` reaches the server: the built bundle, run from a directory holding one, added no environment variable, and its direct external packages have no `.env` loading code.
- Works beside a `web/` folder: with T-224 merged in, the real build answered both without and with the built website there.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One retry: `mechanical_lint_typecheck` (two unneeded template literals in the test). The review found two gaps in the tests: nothing required a 200, and nothing pinned the checkout's own database.

## Anything Alex must decide

This changes CI, so Alex approves the merge.
