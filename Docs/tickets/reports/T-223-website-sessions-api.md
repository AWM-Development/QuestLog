# T-223 — Website sessions: sign in, sign out, stay signed in for 30 days

**Outcome:** shipped
**Branch:** feat/m-web/t-223-website-sessions-api
**Diff:** server routes, one core service, one additive migration
**Complexity tier:** M
**Strategy-gate flag:** yes

## What shipped

The API can sign Alex in with his passphrase and keep him signed in for 30 days. `/trpc`, upload and stream accept that session or a bearer token. No page yet (T-224).

## Test evidence

`pnpm test`, exit 0:

```
@questlog/server:test:  ✓ src/routes/web-auth.routes.test.ts (23 tests) 595ms
@questlog/server:test:  ✓ src/server.trpc.test.ts (138 tests) 371ms
@questlog/server:test:  ✓ src/server.upload.test.ts (9 tests) 210ms
@questlog/core:test:  ✓ |core| src/services/web-session.service.test.ts (6 tests) 56ms
@questlog/mcp:test:  Test Files  34 passed (34)
@questlog/mcp:test:       Tests  192 passed (192)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  57 passed (57)
@questlog/mcp-stdio:test:  Test Files  2 passed (2)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/web:test:  Test Files  46 passed (46)
@questlog/web:test:       Tests  262 passed (262)
@questlog/ci:test:  Test Files  27 passed (27)
@questlog/ci:test:       Tests  1078 passed (1078)
@questlog/server:test:  Test Files  21 passed (21)
@questlog/server:test:       Tests  319 passed (319)
@questlog/core:test:  Test Files  42 passed (42)
@questlog/core:test:       Tests  792 passed (792)
 Tasks:    8 successful, 8 total
```

`pnpm lint` and `pnpm typecheck`: `Tasks:    9 successful, 9 total`. `pnpm build`: `Tasks:    4 successful, 4 total`.

Before the implementation, the new server tests gave `Test Files  3 failed (3)`, `Tests  22 failed (22)` (suites that import the missing service did not load), and the service test failed to load `./web-session.service.js`.

## Exit condition check

- Tests, typecheck, lint: above.
- Every procedure rejects missing and invalid credentials and accepts a session: `apps/server/src/server.trpc.test.ts`.
- Wrong and repeated wrong passphrases, expiry at 30 days, renewal, sign-out, foreign and missing `Origin`, `/mcp` refusing the cookie: `apps/server/src/routes/web-auth.routes.test.ts` and `packages/core/src/services/web-session.service.test.ts`.
- The migration only adds a table: `0023_amusing_ares.sql` is one `CREATE TABLE`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan matched the code. One test timed out because `board.list` reaches GitHub once a request is let through; the test now stubs it.

**Retry log:** 1 retry: 1 mechanical_lint_typecheck (a test helper named `after` read by the linter as a test hook).

## Anything Alex must decide

This changes access control, so Alex merges the PR. The milestone checkbox is left to the orchestrator.
