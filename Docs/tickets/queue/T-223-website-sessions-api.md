# T-223 — Website sessions: sign in, sign out, stay signed in for 30 days

Milestone ref: M-WEB.1 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P1

Branch: feat/m-web/t-223-website-sessions-api

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-058-website-sign-in.md
  - apps/server/src/server.ts
  - apps/server/src/server.trpc.test.ts
  - apps/server/src/test-helpers.ts
  - apps/server/src/routes/mcp-http.routes.ts
  - apps/server/src/routes/mcp-oauth.routes.ts
  - packages/core/src/services/mcp-oauth.service.ts
  - packages/core/src/db/schema/tables.ts
  - .claude/rules/backend.md
  - .claude/rules/db.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. New `web_sessions` table (`sessions` already means game sessions) and a service to create, check, renew and delete them. Store only a hash of the session secret, as the MCP tokens do.
  2. `POST /api/auth/sign-in` checks `MCP_ACCESS_PASSPHRASE` with the existing timing-safe comparison and sets the cookie. `POST /api/auth/sign-out` deletes the session. `GET /api/auth/session` says whether the caller is signed in. Limit repeated wrong passphrases.
  3. Cookie: `HttpOnly`, `SameSite=Strict`, `Secure` when deployed. It lasts 30 days, renewed by use at most once a day.
  4. `/trpc`, upload and stream accept a session or a bearer token through one shared check. `/mcp` accepts bearer tokens only, unchanged.
  5. A cookie-authenticated request that changes something is refused unless its `Origin` is the site's own.
  6. New dependencies allowed: `@fastify/cookie`, `@fastify/rate-limit`.

Out of scope: Any page (T-224). User accounts or a user id. Changing MCP sign-in.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - the every-procedure test in `server.trpc.test.ts` still rejects missing and invalid credentials, and also passes with a session
  - tests cover: wrong passphrase, repeated wrong passphrases, expiry at 30 days, renewal, sign-out ending the session at once, a foreign `Origin` refused, and `/mcp` refusing a session cookie
  - the migration only adds a table

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-WEB.1),
  IMPLEMENTATION_NOTES.md updated with the session design,
  a CHANGELOG.md entry under [Unreleased], morning report written.
  This changes access control, so Alex merges the PR.

## Plan

**Goal:** Alex can sign in to the website with his passphrase and stay signed in for 30 days.

**Steps:**
  1. Move code that will now have two users, with no behaviour change: `generateOpaqueToken` and `hashSecret` from `mcp-oauth.service.ts` to `packages/core/src/lib/secrets.ts`; `timingSafeStringEqual` from `mcp-oauth.routes.ts` to `apps/server/src/lib/passphrase.ts`; `clientKey` from `mcp-oauth.routes.ts` to `apps/server/src/lib/client-address.ts`. Existing OAuth tests stay green, unedited.
  2. Table `web_sessions` in `tables.ts`: `secretHash` text primary key, `expiresAt`, `createdAt`. Export it, generate the migration with `pnpm --filter @questlog/server db:generate` (it must only add a table), and add it to `TABLES_IN_DELETE_ORDER`.
  3. `packages/core/src/services/web-session.service.ts`, each method taking an optional `now: Date`: `create` returns the raw secret and expiry, and deletes expired rows; `check` returns null or `{ expiresAt, renewed }`, and extends to 30 days only when the stored expiry is under 29 days away; `delete` removes one.
  4. `apps/server/src/routes/web-auth.routes.ts`: `POST /api/auth/sign-in`, `POST /api/auth/sign-out`, `GET /api/auth/session`, and `requireSignIn(db, request, reply)`.
     - Sign-in validates its body with Zod and follows `POST /authorize`: same shared `signInLimiter` instance, no `await` between `retryAfterSeconds` and `recordFailure`, 429 with `retry-after`, 401 with one generic message, 500 when no passphrase is configured, `clear` on success.
     - Cookie `questlog_session`: `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` when `request.protocol` is `https`, 30-day max age. Sign-out deletes the row and clears the cookie. `GET /api/auth/session` always answers 200 with `{ signedIn }`.
     - `requireSignIn`: with an `Authorization` header, call `requireBearerToken` unchanged. Otherwise check the cookie; with no valid session, call `requireBearerToken`, which sends today's 401. A cookie request whose method isn't GET or HEAD needs an `Origin` equal to `baseUrl(request)`, else 403; a missing `Origin` is refused too. Sign-out makes the same check. Set the cookie again when the session was renewed. Return the reply whenever one was sent.
  5. In `server.ts` register `@fastify/cookie`, build one `signInLimiter` for both route files, register the new routes, and switch upload, stream and `/trpc` to `requireSignIn`. `/mcp` keeps `requireBearerToken`; don't edit `mcp-http.routes.ts`.
  6. A renewed cookie can't be sent on the SSE stream, which writes its own headers. The session itself is still extended, and the next ordinary request a day later renews the cookie. Say so in the implementation note, with the rest of the session design.

**Reuse map:**
  - hashed secrets and expiry checks → `packages/core/src/services/mcp-oauth.service.ts`
  - passphrase and limiter flow → `POST /authorize` in `apps/server/src/routes/mcp-oauth.routes.ts`
  - site's own origin → `baseUrl` in `apps/server/src/routes/mcp-oauth.view.ts`
  - table and migration → `Docs/PATTERNS.md`'s "A migration with a new table" row
  - limiter and route tests → the passphrase-limit tests in `apps/server/src/routes/mcp-oauth.routes.test.ts`, with `signInClock`

**New abstractions allowed:** `webSessionService`, `requireSignIn`, `packages/core/src/lib/secrets.ts`, `apps/server/src/lib/passphrase.ts`, dependency `@fastify/cookie`. Not `@fastify/rate-limit`: the attempt limiter already exists.

**Files in scope:**
  - packages/core/src/lib/secrets.ts
  - packages/core/src/services/mcp-oauth.service.ts
  - packages/core/src/services/web-session.service.ts
  - packages/core/src/services/web-session.service.test.ts
  - packages/core/src/db/schema/tables.ts
  - packages/core/src/db/schema/index.ts
  - packages/core/src/db/schema/schema.test.ts
  - packages/core/src/db/global-setup.ts
  - packages/core/src/db/migrations/**
  - apps/server/package.json
  - apps/server/scripts/build.externals.mjs
  - apps/server/src/server.ts
  - apps/server/src/server.trpc.test.ts
  - apps/server/src/server.upload.test.ts
  - apps/server/src/lib/passphrase.ts
  - apps/server/src/lib/client-address.ts
  - apps/server/src/routes/mcp-oauth.routes.ts
  - apps/server/src/routes/web-auth.routes.ts
  - apps/server/src/routes/web-auth.routes.test.ts
  - apps/server/src/routes/mcp-http.routes.test.ts

**Tests:** in `web-auth.routes.test.ts`, everything in the Exit condition: wrong passphrase, the 11th wrong one gets 429, expiry at 30 days, renewal at most daily, sign-out ending the session at once, a foreign and a missing `Origin` refused, `/mcp` refusing the cookie. In `server.trpc.test.ts`, every procedure still rejects missing and invalid credentials, and a session is accepted. The upload route accepts a session.

**Risk:** escalate — access control, so Alex merges it. The migration only adds a table.

**Agent:** Sonnet
