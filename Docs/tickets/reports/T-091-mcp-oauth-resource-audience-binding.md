# T-091 — Validate the OAuth `resource` parameter against this server's own URL

**Outcome:** blocked
**Branch:** feat/m-audit/t-091-mcp-oauth-resource-audience-binding
**Diff:** 4 source and test files, +84/-6 lines, plus this report, a note and a changelog entry
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

Nothing is merged. On the branch, `POST /authorize` and the `authorization_code` grant of `POST /token` answer `invalid_target` for a `resource` other than this server's own `/mcp` URL. One existing test in a file outside the plan's scope fails.

## Test evidence

Before the change, `mcp-oauth.routes`, `mcp-http.routes` and `web-auth.routes` tests:

```
Test Files  1 failed | 2 passed (3)
     Tests  2 failed | 53 passed (55)
```

The two failures were the new tests (302 instead of 400, 200 instead of 400). After the change, with `server.static` added:

```
FAIL  src/routes/web-auth.routes.test.ts > POST /api/auth/sign-in > shares its count with POST /authorize
AssertionError: expected 400 to be 429
Test Files  1 failed | 3 passed (4)
     Tests  1 failed | 89 passed (90)
```

`pnpm lint`, `pnpm typecheck`: 9 of 9 tasks successful. `pnpm build`: 4 of 4. `pnpm dead-code:check`: no new findings. The full test suite was left to CI.

## Exit condition check

- `/authorize` and `/token` rejection tests: `mcp-oauth.routes.test.ts`, "resource parameter".
- Full-flow test: passes, body unchanged; the `RESOURCE` constant now names the host the tests call.
- All tests green: not met, see below.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan expects `web-auth.routes.test.ts` to pass unchanged, but one of its tests calls `/authorize` without a `host` header while naming `http://questlog.test/mcp`.

**Retry log:** 0 retries.

## Anything Alex must decide

Whether `apps/server/src/routes/web-auth.routes.test.ts` joins the files in scope. The fix is to add `host: HOST` to the headers of its "shares its count with POST /authorize" request. Tried locally and reverted: that file then passes 23 of 23.
