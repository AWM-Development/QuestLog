# T-224 — Sign-in page, and the website served from the API's address

**Outcome:** shipped
**Branch:** feat/m-web/t-224-website-sign-in-and-hosting
**Diff:** 47 files changed
**Complexity tier:** M
**Strategy-gate flag:** yes (resolved by G-058)

## What shipped

The website has a sign-in page and a sign-out button, and the API serves the built site from its own address. The Docker image includes it.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build`: 9 of 9, 9 of 9 and 4 of 4 tasks successful.

`pnpm test`:

```
@questlog/web:test:  ✓ src/features/auth/auth.test.tsx (17 tests) 1452ms
@questlog/web:test:  ✓ src/features/sources/pages/SourcesPage.test.tsx (8 tests) 119ms
@questlog/server:test:  ✓ src/server.static.test.ts (35 tests) 66ms
@questlog/web:test:  ✓ src/lib/api-fetch.test.ts (7 tests) 4ms
mcp-stdio                 2 files,    5 tests passed
observability-dashboard  15 files,   77 tests passed
server                   22 files,  355 tests passed
web                      49 files,  323 tests passed
observability            11 files,   57 tests passed
mcp                      34 files,  219 tests passed
core                     43 files,  839 tests passed
ci                       30 files, 1240 tests passed
All run with --force. In the all-package run, one ci hook timed out under load
(deny-direct-merge.test.ts); core and ci were then run on their own, and passed.
```

`pnpm --filter @questlog/web test:ui` (375, 768 and 1280 px): `16 passed`.

Red first:

- `server.static.test.ts` before `webRoot`: `10 failed | 25 passed (35)`; after: `35 passed`.
- Web, before the sign-in code: `api-fetch.test.ts` and `auth.test.tsx` failed to import, 2 `Rail` sign-out tests and the `App` redirect test failed, and the `Modal` test without `onClose` threw `onClose is not a function`.

Red first, for the review fixes:

- Return address handling: the two added cases in `auth.test.tsx` failed (`×`), then passed.
- Sources page: the component test `keeps typed text under the error when a refetch fails` failed, and the browser test `pasted text outlasts an ended session` failed at all three widths (`3 failed, 13 passed`: "element(s) not found" for `Paste content`); then all passed.

Second review round, return address handling: 7 added cases failed (`7 failed | 17 passed (24)`), then passed; web `330 passed (330)`. The other packages were left to CI.

`pnpm dead-code:check`: passed (73 in `knip-baseline.json`, 1 removed).

## Exit condition check

- Tests, typecheck, lint: above.
- Playwright flow: `apps/web/e2e/sign-in.e2e.ts` (signed out to sign-in, wrong passphrase, right one loads SourcesPage with data, sign-out) and the existing page tests, which now sign in through the site.
- Page fallback, and API, MCP and OAuth addresses not swallowed: `apps/server/src/server.static.test.ts`.
- Bundle: `sources.e2e.ts` builds it, finds `/trpc`, and finds neither the passphrase nor the access token.
- Docker image: built locally and run against the worktree's database. `/` and a page address returned the site, `/api/nope` and `/assets/nope.js` 404, `/trpc` 401 without a session and data after signing in. Container and image removed.
- Deferred: the site loads and signs in on questlog-dev after merge.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Two test-harness snags: a react-router data router cannot navigate under jsdom, and the inline `Alert` failed the contrast check, so sign-in errors use `FormField`'s error line.

**Retry log:** 2 retries: 1 environment_setup (jsdom navigation), 1 genuine_bug_caught_by_test (contrast).

## Anything Alex must decide

- This changes access control, so Alex approves the merge.
- Follow-up: the inline `Alert` error variant fails the contrast check on an elevated background.
