# T-224 — Sign-in page, and the website served from the API's address

Milestone ref: M-WEB.2 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Blocked on: T-206, T-223 — must be merged into develop first

Complexity tier: M

Strategy-gate flag: yes

Priority: P1

Branch: feat/m-web/t-224-website-sign-in-and-hosting

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-058-website-sign-in.md
  - apps/web/src/lib/trpc.ts
  - apps/web/src/router.tsx
  - apps/web/src/main.tsx
  - apps/web/src/features/sources/hooks/useFileUpload.ts
  - apps/web/src/features/agent-chat/hooks/useChat.ts
  - apps/web/vite.config.ts
  - apps/server/src/server.ts
  - apps/server/Dockerfile
  - .claude/rules/frontend.md
  - Docs/DESIGN_SYSTEM.md
  - Docs/DEVELOPMENT_GUIDE.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. A plain sign-in page built from the existing shared components, and a sign-out control.
  2. Signed-out visitors go to sign-in and return to the page they wanted. A session that ends mid-use does the same.
  3. The API serves the built website. Unknown page addresses load the site; unknown `/api`, `/trpc`, `/mcp` and OAuth addresses still return their own errors.
  4. The Docker image builds and includes `apps/web`. The website calls the API by relative address, with a Vite proxy so local dev works the same way.
  5. New dependency allowed: `@fastify/static`.

Out of scope: Redesigning any page: the look follows the website mockups later. A second host or domain.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - Playwright: signed out goes to sign-in, a wrong passphrase shows an error, the right one loads SourcesPage with data, and sign-out returns to sign-in
  - tests cover the page fallback and that API, MCP and OAuth addresses are not swallowed by it
  - a search of the production web bundle finds no passphrase or token
  - deferred: the site loads and signs in on questlog-dev after merge

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-WEB.2),
  IMPLEMENTATION_NOTES.md updated with the session design,
  a CHANGELOG.md entry under [Unreleased], morning report written.
  This changes access control, so Alex merges the PR.
