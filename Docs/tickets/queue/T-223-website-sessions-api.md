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
