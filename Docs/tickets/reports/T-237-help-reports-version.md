# T-237 — help reports the running QuestLog version

**Outcome:** shipped
**Branch:** feat/m-remote/t-237-help-reports-version
**Diff:** 4 code files (+27/-4), plus this report and the changelog fragment
**Complexity tier:** M
**Strategy-gate flag:** no

## What shipped

`help` returns the onboarding text, a blank line, then `QuestLog version <version>`. The MCP server reports the same version at initialize in place of `0.0.0`. The value is read from the root `package.json` in `packages/mcp/src/version.ts`.

## Test evidence

Red, before the implementation:

```
FAIL help tool returns the server instructions followed by the release version
  - QuestLog version 1.1.5   (expected line missing)
FAIL initialize response reports the release version (T-237)
  Expected: "1.1.5"  Received: "0.0.0"
Tests  2 failed | 3 passed (5)
```

`pnpm lint --force`, `pnpm typecheck --force`, `pnpm build --force`:

```
lint:      Tasks: 9 successful, 9 total
typecheck: Tasks: 9 successful, 9 total
build:     Tasks: 4 successful, 4 total
```

`pnpm exec turbo test --force`, then `core` and `ci` on their own:

```
mcp-stdio                Tests    5 passed (5)
observability-dashboard  Tests   77 passed (77)
server                   Tests  319 passed (319)
web                      Tests  293 passed (293)
observability            Tests   57 passed (57)
mcp                      Tests  214 passed (214)
core                     Tests  811 passed (811)
ci                       Tests 1118 passed (1118)
mcp contract             Tests    2 passed (2)
```

In the parallel run, `ci`'s `deny-direct-merge.test.ts` hit its 10 s `beforeAll` timeout (906 passed, 212 skipped) and turbo stopped before `core` reported. This change doesn't touch that suite, and both passed run on their own.

## Exit condition check

- `help` starts with the server `instructions` and ends with the version line, and `getServerVersion().version` matches: both in `help.test.ts`, with the expected value read from the root `package.json` by `readFileSync`.
- `pnpm --filter @questlog/server build` and `pnpm --filter @questlog/mcp-stdio build` both succeeded.
- Version inlined, `scripts` block not:

```
== apps/server/dist/main.js
19700:var version = "1.1.5";
19703:var QUESTLOG_VERSION = version;
20319:    { name: "questlog-mcp", version: QUESTLOG_VERSION },
== apps/mcp-stdio/dist/main.js
71661:var version = "1.1.5";
71664:var QUESTLOG_VERSION = version;
72376:    { name: "questlog-mcp", version: QUESTLOG_VERSION },
```

A grep for `db:migrate`, `turbo run` and `"scripts"` finds nothing in the stdio bundle. Its one hit in the server bundle is the server's own log message naming `db:migrate`, not `package.json`.

## Built server start

`node dist/main.js` in `apps/server`, `NODE_ENV=production`, against the lane's `questlog` database (port 5479, migrated by hand first: lane provisioning only migrates the test databases), with dummy API keys:

```
pid 90890
  PID ELAPSED COMMAND
90890   00:05 node dist/main.js
HTTP/1.1 200 OK
vary: Origin
content-type: application/json; charset=utf-8
content-length: 34
Date: Fri, 25 Dec 2026 16:14:26 GMT
Connection: keep-alive
Keep-Alive: timeout=72

{"status":"ok","commit":"unknown"}
--- after 30s
  PID ELAPSED COMMAND
90890   00:30 node dist/main.js
HTTP/1.1 200 OK
vary: Origin
content-type: application/json; charset=utf-8
content-length: 34
Date: Fri, 25 Dec 2026 16:14:51 GMT
Connection: keep-alive
Keep-Alive: timeout=72

{"status":"ok","commit":"unknown"}
--- server log
[observability] comment endpoints disabled — OBSERVABILITY_DATABASE_URL environment variable is required
Server listening on http://localhost:3237
```

The observability warning is expected: `OBSERVABILITY_DATABASE_URL` was left unset so nothing reached a remote database. `commit` is `unknown` because a worktree's `.git` is a file.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan held as written. Time went on the full test run.

**Retry log:** 0 retries.

## Anything Alex must decide

None.
