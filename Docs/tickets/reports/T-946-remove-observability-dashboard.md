# T-946 — Remove the observability dashboard

**Outcome:** shipped
**Branch:** feat/m-obs/t-946-remove-observability-dashboard
**Diff:** about 97 files, mostly deletions (about 6,850 lines removed)
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-051)

## What shipped

The dashboard app and the server code only it used are gone. The observability store, its tables, data and `ingest` and `sync-diff-stats` commands stay.

## Test evidence

From `turbo test`:

```
@questlog/ui:test:  Test Files  6 passed (6)
@questlog/ui:test:       Tests  50 passed (50)
@questlog/mcp-stdio:test:  Test Files  3 passed (3)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/observability:test:  Test Files  9 passed (9)
@questlog/observability:test:       Tests  56 passed (56)
@questlog/server:test:  Test Files  19 passed (19)
@questlog/server:test:       Tests  369 passed (369)
@questlog/web:test:  Test Files  49 passed (49)
@questlog/web:test:       Tests  333 passed (333)
@questlog/mcp:test:  Test Files  38 passed (38)
@questlog/mcp:test:       Tests  275 passed (275)
@questlog/ci:test:  Test Files  41 passed (41)
@questlog/ci:test:       Tests  1922 passed (1922)
@questlog/core:test:  Test Files  51 passed (51)
@questlog/core:test:       Tests  1027 passed (1027)
 Tasks:    8 successful, 8 total
```

`pnpm lint`: `Tasks: 9 successful, 9 total`. `pnpm typecheck`: `Tasks: 9 successful, 9 total`. `pnpm build`: `Tasks: 3 successful, 3 total`. `turbo test`: `Tasks: 8 successful, 8 total`.

| Package | Tests passed |
| --- | --- |
| core | 1027 |
| server | 369 |
| mcp | 275 |
| mcp-stdio | 7 |
| observability | 56 |
| web | 333 |
| ui | 50 |
| ci | 1922 |

`pnpm --filter @questlog/web test:ui`: `36 passed (57.0s)`, for example `✓ 36 e2e/sources.e2e.ts:62:1 › production bundle holds no passphrase or access token`.

## Exit condition check

- Tests, typecheck, lint: above. Dead-code and boundary checks: run on the commit, results in the PR.
- `apps/observability-dashboard` doesn't exist, and both `git grep` commands of the ticket find nothing.
- A batch of 100 calls gets no 404: `apps/server/src/server.trpc.test.ts`, now with `session.list`.
- The built server, started with `OBSERVABILITY_DATABASE_URL` unset, answered `/health` with `{"status":"ok","commit":"unknown"}`, HTTP 200.

## Reviewer verdict

Pending: reviewed on the PR.

## Efficiency notes

The plan matched the code, so nothing beyond it had to be explored.

**Retry log:** 0 retries.

## Anything Alex must decide

Nothing to decide. The PR waits for approval because `.env.example` is on the must-approve list. Four lines were added to `knip-baseline.json` by hand for `packages/ui`'s StateMessage, which `Docs/DESIGN_SYSTEM_V2.md` keeps for the website.
