# T-257 — CI starts the built server

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-257-ci-starts-built-server
**Diff:** `scripts/ci-start-server.sh`, its test, one CI step, and the wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

CI now starts `apps/server/dist/main.js` on a free port after the test databases are provisioned, waits for `/health` to answer, and stops it. An early exit (any status) or no answer within the time limit fails the job and prints the server's output.

## Test evidence

Red, before the script existed:

```
 Test Files  1 failed (1)
      Tests  7 failed (7)
```

Green, with one more case added for cloud sessions:

```
 ✓ src/start-built-server.test.ts (8 tests) 8381ms
   ✓ ci-start-server.sh > passes a bundle that answers /health, and stops it  450ms
   ✓ ci-start-server.sh > fails a bundle that exits 0 at startup  316ms
   ✓ ci-start-server.sh > fails a bundle that exits 1 at startup  361ms
   ✓ ci-start-server.sh > fails a bundle that never listens, and stops it  2629ms
   ✓ ci-start-server.sh > kills a bundle that ignores the request to stop  3639ms
   ✓ ci-start-server.sh > starts it on the test database with dummy keys  338ms
   ✓ ci-start-server.sh > uses port 5433 and the lane's own database in a cloud session  347ms
   ✓ ci-start-server.sh > uses DATABASE_URL when it is set  301ms
 Test Files  1 passed (1)
      Tests  8 passed (8)
```

`pnpm lint`, `pnpm typecheck` and `pnpm build` pass. `pnpm test` passes (turbo replayed 7 of its 8 tasks from cache; `@questlog/ci` ran):

```
mcp-stdio 5, observability-dashboard 77, observability 57, mcp 219,
web 293, server 319, core 839, ci 1248 passed
```

Against a fresh real build:

```
ci-start-server: tmp/worktrees/T-257/apps/server/dist/main.js answered /health
```

## Exit condition check

- Tests, typecheck, lint: above.
- Passes on `develop`: this branch changes no server code, and the real build above answered.
- Fails for a bundle that exits 0 and one that never listens, showing output: `packages/ci/src/start-built-server.test.ts`.
- Works beside a `web/` folder: T-224's built bundle answered both without and with one. Copied where its new dependency wasn't installed, it failed with `ERR_MODULE_NOT_FOUND` printed.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One retry: `mechanical_lint_typecheck` (two unneeded template literals in the test).

## Anything Alex must decide

This changes CI, so Alex approves the merge.
