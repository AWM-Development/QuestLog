# G-058 — Website sign-in

Gate type: 🧠 strategy

Milestone ref: `Docs/AUTOPILOT_MANDATE.md` § 9 (website direction)

Opened: 2026-12-24 — by agent during planning with Alex

Context files (load ONLY these):
  - Docs/AUTOPILOT_MANDATE.md § 9
  - apps/server/src/routes/mcp-oauth.routes.ts
  - packages/core/src/services/mcp-oauth.service.ts
  - apps/web/src/lib/trpc.ts

Open question: How does Alex sign in to the website: (a) his passphrase and a
  session cookie, (b) an outside account such as Google or Discord, limited to
  him, or (c) full multi-user accounts?

Blocks: every website screen.

## Why now

The website has no sign-in and the API needs one, so no website screen can load
campaign data. The website also has no home yet: the deployed app contains only
the API. Where it lives affects how sign-in works, so this decides both.

## Options

| | (a) Passphrase and cookie | (b) Google or Discord, Alex only | (c) Multi-user accounts |
|---|---|---|---|
| Signing in | Type the passphrase MCP already uses | Click "Sign in with…" | Each person has an account |
| Effort | Small: 2 tickets | Medium: 3 to 4 tickets, plus an app registered with the provider | Large: its own milestone. Every campaign needs an owner and every query a permission check |
| Players and sharing later | Needs accounts added first | Closer, still needs campaign ownership | Ready |
| Staying signed in | 30 days, renewed by use | Same | Same |
| Signing out everywhere | Delete the stored sessions | Same | Same, per person |
| Forged requests from other sites | Blocked by a same-site cookie and an origin check | Same, plus the provider's own check | Same |
| Local dev and Playwright | Type a test passphrase | Needs a test-only way round the provider | Seeded test users |
| Shared with MCP | Same passphrase, separate sessions | Two ways to sign in unless MCP changes too | One identity, after reworking MCP sign-in |

## Recommendation

**(a), with the website served from the same address as the API.**

One person uses this, and the passphrase already exists. The same address lets
the browser send the cookie only to QuestLog, and avoids a second host. Page
code can't read the cookie, unlike a token kept in the browser.

(b) mostly buys convenience. (c) is only worth its cost once players sign in.

## If Alex says yes

1. API: sign in, sign out, a stored session (hashed, like MCP tokens), and one
   check that accepts either a session or an MCP token.
2. Website: a sign-in page, sending people there when a session ends, and the
   API serving the built site.

MCP keeps working exactly as it does now.

## Hard to undo

Little. Sessions can gain a user id later without signing anyone out of MCP.
Moving the website to its own address later would mean revisiting the cookie.

## Resolution (2026-12-24)

Alex chose **(a)**: sign in with the existing passphrase, stay signed in for 30
days, and serve the website from the API's address. No player accounts.

Tickets: T-223 (API sessions), then T-224 (sign-in page and serving the site).
