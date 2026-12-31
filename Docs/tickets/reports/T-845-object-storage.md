# T-845 — Uploaded files survive a deploy

**Outcome:** shipped
**Branch:** feat/milestone-20/t-845-object-storage
**Diff:** 25 files changed, the lockfile and this report included
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-773)

## What shipped

A third `StorageProvider` keeps uploaded files in an S3-compatible bucket. `createStorageFromEnv` picks it for the server, the import worker and `mcp-stdio`. Nothing changes until the four settings are on an app.

## Test evidence

Red, `storage.service.test.ts` before the code: `Tests 20 failed | 31 passed (51)`. After: `Tests 51 passed (51)`.

Review fixes. `start-built-server.test.ts` before the script blanked the settings: `Tests 1 failed | 12 passed (13)`, then `Tests 13 passed (13)`. With `createLocalFilesystemStorage` swapped into the all-four branch, "uses the bucket when all four are set" fails (`expected "send" to be called 1 times, but got 0 times`, `1 failed | 50 passed (51)`); swapped back, 51 pass.

`pnpm lint` 10 of 10 tasks, `pnpm typecheck` 10 of 10, `pnpm build` 4 of 4. `pnpm dead-code:check` passed with no new findings.

`turbo test --force`, 9 of 9 tasks, after the review fixes:

```
@questlog/core:test:  ✓ |core| src/services/storage.service.test.ts (51 tests) 146ms
@questlog/mcp-stdio:test:  Test Files  3 passed (3)
@questlog/mcp-stdio:test:       Tests  7 passed (7)
@questlog/ui:test:  Test Files  6 passed (6)
@questlog/ui:test:       Tests  50 passed (50)
@questlog/observability-dashboard:test:  Test Files  16 passed (16)
@questlog/observability-dashboard:test:       Tests  79 passed (79)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  65 passed (65)
@questlog/server:test:  Test Files  22 passed (22)
@questlog/server:test:       Tests  400 passed (400)
@questlog/web:test:  Test Files  49 passed (49)
@questlog/web:test:       Tests  333 passed (333)
@questlog/ci:test:  Test Files  40 passed (40)
@questlog/ci:test:       Tests  1866 passed (1866)
@questlog/mcp:test:  Test Files  38 passed (38)
@questlog/mcp:test:       Tests  275 passed (275)
@questlog/core:test:  Test Files  52 passed (52)
@questlog/core:test:       Tests  1063 passed (1063)
 Tasks:    9 successful, 9 total
```

In a cloud session, which has the two `AWS_*` keys set and the other two not:

```
## shell
BUCKET_NAME unset
AWS_ENDPOINT_URL_S3 unset
AWS_ACCESS_KEY_ID set
AWS_SECRET_ACCESS_KEY set
## apps/server: pnpm exec vitest run
 Test Files  22 passed (22)
      Tests  400 passed (400)
## apps/mcp-stdio: pnpm exec vitest run
 Test Files  3 passed (3)
      Tests  7 passed (7)
## pnpm build && scripts/ci-start-server.sh
ci-start-server: apps/server/dist/main.js answered /health
## pnpm --filter @questlog/web test:ui
  ✓  35 e2e/sources.e2e.ts:62:1 › production bundle holds no passphrase or access token (3.7s)
  35 passed (1.1m)
```

An earlier forced run failed `server` with all 363 tests passing: three uncaught `socket.destroySoon is not a function` errors from `@hono/node-server`, raised in `mcp-http.routes.test.ts`. It did not repeat.

Built bundles, by hand, with made-up settings:

```
== server, four settings
Storage: object storage
{"status":"ok","commit":"unknown"}
== server, secret access key removed
exit 1
ValidationError: Object storage is only partly configured. Missing: AWS_SECRET_ACCESS_KEY
made-up values in output: 0
== stdio, four settings
Storage: object storage
QuestLog MCP server ready (stdio)
== stdio, secret access key removed
exit 1
QuestLog MCP server failed to start — storage init failed: Object storage is only partly configured. Missing: AWS_SECRET_ACCESS_KEY
```

## Exit condition check

- Tests, typecheck, lint: above.
- Existing provider tests against the new one, no network: the `bucket` row in `providers`, on a stand-in client.
- The three environments: the `createStorageFromEnv` tests, including that a refusal names only the missing settings and holds no value.
- Built server with no storage settings: `scripts/ci-start-server.sh` answered `/health`, in a shell with the two `AWS_*` keys set.
- Real bucket: not verified. Deferred to Alex.

## For Alex: create the buckets and check on dev

`Docs/DEPLOY_SETUP_CHECKLIST.md` § 2.1. From the repo root:

1. `fly storage create -c fly.dev.toml --name <dev-bucket-name>`, private.
2. `fly storage create -c fly.prod.toml --name <prod-bucket-name>`, a different name.
3. `fly secrets list -c fly.<env>.toml` shows all four names.
4. After the deploy, `fly logs -c fly.<env>.toml` shows `Storage: object storage`.
5. On dev, upload a source, deploy again, and check with `fly storage dashboard <dev-bucket-name>` that the file is still there.

Files uploaded earlier don't come back.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One extra round to work out why the built server refused to start locally: the shell already exported two of the four names.

**Retry log:** 1 retry: 1 environment_setup. A review round followed: the tests and start checks now blank the settings, and the all-four test proves the bucket is used.

## Anything Alex must decide

Nothing. One thing to know: in a shell that exports only `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, as a cloud session does, the `dev`, `process-imports` and `smoke:mcp-remote` scripts refuse to start until the two are unset. The tests, `test:ui` and `scripts/ci-start-server.sh` set all four to empty. No `*.e2e.ts` check was added: the `apps/web` change is Playwright configuration only.

The review's note that a failed bucket write leaves a source row behind was not changed.
