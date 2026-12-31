# T-845 — Uploaded files survive a deploy

**Outcome:** shipped
**Branch:** feat/milestone-20/t-845-object-storage
**Diff:** 20 files changed, the lockfile and this report included
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-773)

## What shipped

A third `StorageProvider` keeps uploaded files in an S3-compatible bucket. `createStorageFromEnv` picks it for the server, the import worker and `mcp-stdio`. Nothing changes until the four settings are on an app.

## Test evidence

Red, `storage.service.test.ts` before the code: `Tests 20 failed | 31 passed (51)`. After: `Tests 51 passed (51)`.

`pnpm lint` 10 of 10 tasks, `pnpm typecheck` 10 of 10, `pnpm build` 4 of 4. `pnpm dead-code:check` passed with no new findings.

`turbo test --force`, 9 of 9 tasks:

```
core 1044 passed (49 files)          server 363 passed (22 files)
mcp 275 passed (38 files)            mcp-stdio 7 passed (3 files)
web 330 passed (48 files)            ui 50 passed (6 files)
ci 1866 passed (40 files)            observability 65 passed (11 files)
observability-dashboard 79 passed (16 files)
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
- Built server with no storage settings: `scripts/ci-start-server.sh` answered `/health`, with no `AWS_*` variable in the shell (see below).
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

**Retry log:** 1 retry: 1 environment_setup.

## Anything Alex must decide

A shell that exports `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` for another purpose, as cloud sessions do, now counts as partly configured. There the server refuses to start, and `pnpm exec vitest run` in `apps/server` fails the tests that build the app without a storage. `pnpm test` is not affected, because turbo does not pass those variables through, and neither is a shell without them. The code follows the ticket's rule. The alternative is to treat storage as configured only when `BUCKET_NAME` or `AWS_ENDPOINT_URL_S3` is set.
