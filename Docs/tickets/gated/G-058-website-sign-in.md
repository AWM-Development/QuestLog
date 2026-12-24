# G-058 — Website sign-in

Gate type: 🧠 strategy

Milestone ref: Docs/AUTOPILOT_MANDATE.md § 9 (website direction)

Opened: 2026-12-24 — by agent during planning with Alex

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 9
  - apps/server/src/routes/mcp-oauth.routes.ts
  - packages/core/src/services/mcp-oauth.service.ts
  - apps/web/src/lib/trpc.ts

Open question: How does Alex sign in to the website: (a) a passphrase login that
  issues a secure session cookie, (b) sign-in through a provider limited to his
  account, or (c) full multi-user accounts?

Blocks: every website screen. The web client has no sign-in, and the API needs a token.

Notes: Placeholder. The investigation and one-page recommendation come next.
  Starting lean is (a), built so a user id can be added later. For each option,
  answer: effort, what it blocks later, session expiry and revocation, cross-site
  request protection, how local dev and Playwright sign in, and whether MCP and
  web share one identity.
