# Website sign-in

One person uses QuestLog, so there are no user accounts: one passphrase signs in, both for the website and on the OAuth screen that MCP clients open. The design is `G-058` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-058-website-sign-in.md)).

## Website sessions

Signing in creates a session and sets a cookie (`T-223`). The `web_sessions` table holds only a hash of the cookie's secret. The table is not called `sessions`, which means game sessions. It has no user id.

The cookie is `HttpOnly` and `SameSite=Strict`, and `Secure` over HTTPS. A session lasts 30 days and is extended when more than a day of that has been used.

`requireSignIn` guards the tRPC routes, uploads and the conversation stream. It accepts a bearer token or a website session:

- A request with an `Authorization` header is judged by that header alone, so a valid cookie never rescues a bad token.
- A request with neither gets the same 401 as a missing token.
- A cookie request that writes must have an `Origin` equal to the server's own address. A missing one is refused.

The conversation stream writes its own headers, so it can't send a renewed cookie. The stored session is still extended, and a later ordinary request sends the cookie again.

Both sign-in forms, like other changes from a browser, need an `Origin` equal to the server's own address.

Website sign-in and the OAuth screen share one limit on failed attempts, so wrong passphrases count together.

## The current passphrase

Every sign-in is tied to the passphrase it was made under (`S-7`). The server numbers its passphrases, and `access_passphrases` holds the current number with a hash of that passphrase. A session, code or token stores the number it was issued under and works only while that number is current.

At startup the server compares its passphrase with the stored hash, and moves to the next number when they differ. Going back to an earlier passphrase counts as a new one, so its old sign-ins don't come back. A server with no passphrase configured keeps the number as it is. A row written without a number belongs to the first.

The hash is a slow, salted one (scrypt), unlike the fast hash of the random secrets: a passphrase is chosen by a person, so a copy of the database must not make it cheap to guess.

A script that issues a token straight into the database asks `latestGeneration` for the number.

## Serving the site

The API serves the built website from the same address (`T-224`), when it finds it beside its bundle. A read of an address that has no route gets `index.html`, so that links into the site work. That fallback never applies under `/api`, `/trpc`, `/mcp`, `/.well-known`, `/authorize`, `/token`, `/register`, `/health` or `/assets`: a mistyped API or OAuth address must fail as an API does, and a missing asset must not come back as a page. A new API prefix is added to `NOT_SITE_ADDRESSES` in `server.ts`.

Each built file has its own route, so unknown addresses still reach that fallback. Files under `assets` are cached for a year, the rest are checked each time.

In development the site runs on Vite, which forwards `/api` and `/trpc` to the API. `changeOrigin` must stay off. Turned on, it rewrites `Host`, the own-origin check no longer matches the browser, and every signed-in write gets 403. The short string form of a proxy entry turns it on, so the entries are objects.

## When a session ends

Every API call from the website goes through `apiFetch`. A 401 from anywhere but `/api/auth/` means the session ended. The passphrase form is then shown over the page, which stays mounted, and failed queries are fetched again.

So a mounted page must also keep its content when a refetch fails, or typed text is lost. Branch on missing data, not on an error flag. The sources page shows its full-page error only when no list has ever loaded.

Under jsdom a react-router data router cannot navigate, so the sign-in tests use `MemoryRouter`.

## The OAuth resource check

An OAuth token is bound to one resource server (RFC 8707). Both `POST /authorize` and the authorization code exchange at `/token` compare `resource` with this server's own MCP address, the one its metadata advertises (`T-091`).

The match is exact: a trailing slash or another spelling of the host is rejected. The check sits in the routes, because the service has no request to derive the address from. At `/authorize` it runs before the passphrase is looked at, so a request for another resource is not counted as a sign-in attempt.

The server trusts the proxy's forwarded headers to know its own address. After a change to the OAuth routes or the HTTP transport, `apps/server/scripts/verify-mcp-remote.ts` checks a deployed server, which tests with a simulated request can't.
