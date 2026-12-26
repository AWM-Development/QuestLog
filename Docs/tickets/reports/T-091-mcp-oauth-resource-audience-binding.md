# T-091 — Validate the OAuth `resource` parameter against this server's own URL

**Outcome:** shipped
**Branch:** feat/m-audit/t-091-mcp-oauth-resource-audience-binding
**Diff:** 5 source and test files, plus this report, a note and a changelog entry
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`POST /authorize` and the `authorization_code` grant of `POST /token` answer `invalid_target` for a `resource` other than this server's own `/mcp` URL.

## Test evidence

Before the change, `mcp-oauth.routes`, `mcp-http.routes` and `web-auth.routes` tests:

```
Test Files  1 failed | 2 passed (3)
     Tests  2 failed | 53 passed (55)
```

The two failures were the new tests (302 instead of 400, 200 instead of 400). After the change, with `server.static` added:

```
 ✓ src/routes/mcp-oauth.routes.test.ts > mcp-oauth routes > full authorization code flow > registers, authorizes with the correct passphrase, and exchanges the code for tokens 14ms
 ✓ src/routes/mcp-oauth.routes.test.ts > mcp-oauth routes > resource parameter > is rejected at /authorize when it names another server, and no code is stored 4ms
 ✓ src/routes/mcp-oauth.routes.test.ts > mcp-oauth routes > resource parameter > is rejected at /token when it names another server, even if the code was stored with it 5ms
 ✓ src/routes/web-auth.routes.test.ts > POST /api/auth/sign-in > shares its count with POST /authorize 11ms
 Test Files  4 passed (4)
      Tests  90 passed (90)
```

`pnpm lint`, `pnpm typecheck`: 9 of 9 tasks successful. `pnpm build`: 4 of 4. `pnpm dead-code:check`: no new findings. The full test suite was left to CI.

## Exit condition check

- `/authorize` and `/token` rejection tests: `mcp-oauth.routes.test.ts`, "resource parameter".
- Full-flow test: passes, body unchanged; the `RESOURCE` constant now names the host the tests call.
- All tests green: the four affected files pass; the full suite is CI's.
- Typecheck and lint clean: above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan first expected `web-auth.routes.test.ts` to pass unchanged, but one of its tests called `/authorize` without a `host` header while naming `http://questlog.test/mcp`. The plan now lists the file, and that request sends the header.

**Retry log:** 0 retries.

## Anything Alex must decide

Merge approval, as the plan marks this sign-in code. The comparison is exact, so a client sending another form of the address (a trailing slash, another spelling of the host) is refused.
