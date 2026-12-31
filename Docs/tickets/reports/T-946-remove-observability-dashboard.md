# T-946 — Remove the observability dashboard

**Outcome:** shipped
**Branch:** feat/m-obs/t-946-remove-observability-dashboard
**Diff:** about 97 files, mostly deletions (about 6,850 lines removed)
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-051)

## What shipped

The dashboard app and the server code only it used are gone. The observability store, its tables, data and `ingest` and `sync-diff-stats` commands stay.

## Test evidence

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

`pnpm --filter @questlog/web test:ui`: `36 passed (57.0s)`.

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
