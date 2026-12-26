# T-224 — Sign-in page, and the website served from the API's address

**Outcome:** shipped
**Branch:** feat/m-web/t-224-website-sign-in-and-hosting
**Diff:** 41 files changed
**Complexity tier:** M
**Strategy-gate flag:** yes (resolved by G-058)

## What shipped

The website has a sign-in page and a sign-out button, and the API serves the built site from its own address. The Docker image includes it.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build`: 9 of 9, 9 of 9 and 4 of 4 tasks successful.

`pnpm test`:

```
@questlog/web:test:  ✓ src/features/auth/auth.test.tsx (15 tests) 1488ms
@questlog/server:test:  ✓ src/server.static.test.ts (35 tests) 229ms
@questlog/web:test:  ✓ src/lib/api-fetch.test.ts (7 tests) 5ms
mcp-stdio                 2 files,    5 tests passed
observability-dashboard  15 files,   77 tests passed
web                      49 files,  319 tests passed
server                   22 files,  355 tests passed
observability            11 files,   57 tests passed
mcp                      34 files,  214 tests passed
ci                       30 files, 1240 tests passed
core                     43 files,  830 tests passed
Tasks: 8 successful, 8 total (run with --force, 0 cached)
```

`pnpm --filter @questlog/web test:ui` (375, 768 and 1280 px): `13 passed`.

Red first:

- `server.static.test.ts` before `webRoot`: `10 failed | 25 passed (35)`; after: `35 passed`.
- Web, before the sign-in code: `api-fetch.test.ts` and `auth.test.tsx` failed to import, 2 `Rail` sign-out tests and the `App` redirect test failed, and the `Modal` test without `onClose` threw `onClose is not a function`.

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
- Text on SourcesPage is not safe across an ended session. In a browser probe (paste text, end the session, let a background refetch of the source list get 401): signing in at once kept the text; signing in after 12 seconds did not, because the page had replaced itself with "Failed to load sources". A submit that gets 401 starts no refetch and keeps the text. Follow-up: have `SourcesPage` keep its content when a refetch fails.
- Follow-ups: `.env.example` still describes `VITE_API_URL` as the web app's API address; the inline `Alert` error variant fails the contrast check on an elevated background.
