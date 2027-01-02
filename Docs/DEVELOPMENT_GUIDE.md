# QuestLog — Development Guide

**Location:** `Docs/DEVELOPMENT_GUIDE.md`

**Purpose:** Coding conventions, patterns, and discipline that keep the codebase consistent as features accumulate — project structure, tooling choices, TDD, code patterns (tRPC/Drizzle/React), error handling, and the completion checklist. This is the "how we write code" doc. For "how work gets picked up and shipped," see `Docs/tickets/EXECUTOR_ROUTINE.md` (the live pipeline) — §3 and §10 below cover only the parts of that process a human needs when working interactively rather than through a ticket.

**Related Docs:**
- `Docs/README.md` — Overview of all project documentation
- `Docs/PRD.md` — Product specification (reference for feature details)
- `Docs/milestones/MILESTONES_V1_MCP.md` — Canonical v1 task breakdown
- `Docs/tickets/TICKET_SPEC.md` / `EXECUTOR_ROUTINE.md` — the ticket pipeline (supersedes the old copy-paste session template previously referenced here)

**Last Updated:** 2026-07-07

---

## 1. Project Structure

```
questlog/
├── apps/
│   ├── web/                    # React frontend (Vite + Tailwind)
│   │   ├── src/
│   │   │   ├── components/     # Shared UI components (by-kind subdirs + styles.ts)
│   │   │   │   ├── buttons/    # Button, IconButton, Chip
│   │   │   │   ├── inputs/     # FormField, Input, Select, Textarea
│   │   │   │   ├── surfaces/   # Card, EntityAvatar
│   │   │   │   ├── feedback/   # Alert
│   │   │   │   ├── overlays/   # Modal
│   │   │   │   ├── layout/     # PageScaffold
│   │   │   │   ├── utilities/  # ErrorBoundary, PlaceholderPage
│   │   │   │   └── styles.ts   # Shared style presets (internal to components)
│   │   │   ├── features/       # Feature modules (co-located)
│   │   │   │   ├── agent-chat/
│   │   │   │   │   ├── components/
│   │   │   │   │   │   ├── chrome/
│   │   │   │   │   │   ├── context/
│   │   │   │   │   │   └── messages/
│   │   │   │   │   ├── pages/
│   │   │   │   │   ├── hooks/
│   │   │   │   │   ├── api.ts       # tRPC hook wrappers
│   │   │   │   │   └── index.ts
│   │   │   │   ├── session-log/
│   │   │   │   │   ├── components/
│   │   │   │   │   │   ├── editor/
│   │   │   │   │   │   └── layout/
│   │   │   │   │   ├── pages/
│   │   │   │   ├── entity-graph/
│   │   │   │   └── ...
│   │   │   ├── layouts/        # AppShell.tsx (shell), Rail.tsx (56px icon nav)
│   │   │   ├── lib/            # Utilities, constants, types
│   │   │   ├── styles/         # Global styles, theme tokens (index.css)
│   │   │   └── App.tsx
│   │   └── vite.config.ts
│   └── server/                 # Fastify + tRPC backend
│       ├── src/
│       │   ├── routers/        # tRPC routers (one per domain)
│       │   │   ├── campaign.ts
│       │   │   ├── session.ts
│       │   │   ├── entity.ts
│       │   │   └── _app.ts     # Root router (merges all)
│       │   ├── services/       # Business logic layer
│       │   │   ├── import.service.ts
│       │   │   ├── rag.service.ts
│       │   │   ├── entity.service.ts
│       │   │   └── ...
│       │   ├── db/
│       │   │   ├── schema/     # Drizzle schema definitions
│       │   │   ├── migrations/ # Generated migrations
│       │   │   └── index.ts    # DB client export
│       │   ├── lib/            # Shared utilities
│       │   └── server.ts       # Fastify app + tRPC plugin
│       └── vitest.config.ts
├── packages/
│   └── shared/                 # Shared types, validators, constants
│       ├── src/
│       │   ├── types/          # Shared TypeScript types
│       │   ├── validators/     # Zod schemas (shared input validation)
│       │   └── constants/
│       └── package.json
├── package.json                # Workspace root
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── .env.example
├── docker-compose.yml          # Local Postgres + pgvector
└── PRD.md
```

### Why This Structure

**Feature co-location (frontend):** Each feature owns its components, hooks, and API bindings. This prevents the "200 files in /components" problem and makes it obvious where new code for a feature goes.

**Router → Service → DB (backend):** tRPC routers are thin — they validate input (via Zod) and call services. Services contain business logic. DB access goes through Drizzle. This separation makes testing straightforward: you can test services without HTTP, and routers without a real database.

**Shared package:** Types and Zod schemas that both frontend and backend need live in `packages/shared`. This is the core benefit of the monorepo — a single source of truth for data shapes.

---

## 2. Tooling Choices

| Tool | Role | Why |
|---|---|---|
| **pnpm** | Package manager | Fast, disk-efficient, strict dependency resolution |
| **Turborepo** | Build orchestration | Minimal config, fast cached builds, good enough for solo dev |
| **Vitest** | Testing | Vite-native, fast, TypeScript-first, Jest-compatible API |
| **Zod** | Validation | Runtime type validation, integrates with tRPC and Drizzle |
| **Biome** | Linting + formatting | Single tool, fast (Rust-based), replaces ESLint + Prettier |

---

## 3. Branching Strategy

**`main` is the deployed branch — never a base or target for feature work.** `develop` is the integration branch: every feature branch is cut from `develop` and PR's back into `develop`. `develop` → `main` is a separate, manual release step Alex performs when there's something to deploy; no automation ever opens or merges that PR. Full detail and rationale: `Docs/IMPLEMENTATION_NOTES.md` §"Branch model".

### Branch Naming

For ticket-pipeline work (the normal case — see `Docs/tickets/TICKET_SPEC.md` §"Branch naming"):

```
develop                                    # Integration branch — PRs land here
├── tickets/<milestone-slug>               # Ticket-drafting sessions (docs-only)
└── feat/<milestone-group>/t-###-<slug>    # One per ticket, executor-created
```

For interactive (non-ticket) work — fixes, chores, exploratory refactors not tracked as a ticket:

```
├── fix/<description>         # Bug fixes
├── refactor/<description>    # Non-functional improvements
└── chore/<description>       # Tooling, config, deps
```

**Examples:**
- `feat/m-mcp/t-002-write-preview-confirm-audit-plumbing`
- `fix/entity-linking-duplicate-detection`
- `chore/ci-pipeline-setup`

### Workflow Per Feature

```
1. Branch from develop          →  git checkout -b <branch-name> develop
2. Implement with TDD           →  (see §4)
3. Self-review                  →  (see §10)
4. Open a PR into develop       →  if a ticket, only the reviewer or Alex merges it (AGENTS.md)
5. Delete feature branch        →  after merge
```

Keep branches short-lived. A feature branch should live for 1–3 sessions max (a ticket's ~5-hour session budget, per `TICKET_SPEC.md`). If a feature is bigger than that, break it into smaller branches/tickets that each merge independently.

---

## 4. Test-Driven Development

### The Discipline

Every feature follows Red → Green → Refactor:

1. **Red:** Write a failing test that describes the behavior you want.
2. **Green:** Write the minimum code to make it pass.
3. **Refactor:** Clean up while tests stay green.

This isn't optional or aspirational — it's the process. The benefit for a learning project is enormous: tests force you to think about interfaces before implementation, and they catch regressions as you learn and refactor.

### Testing Layers

| Layer | What to Test | Tool | Location |
|---|---|---|---|
| **Unit** | Services, utilities, pure functions, Zod schemas | Vitest | `*.test.ts` next to source file |
| **Integration** | tRPC routers with real DB, RAG pipeline wiring — external APIs (Voyage, Anthropic) mocked via injected `fetchFn`/client | Vitest + test DB | `*.test.ts` next to source file (no separate suffix — see note below) |
| **Real-API E2E** | Full pipeline against a real DB *and* the real external API (e.g. Voyage embeddings) — proves retrieval quality, not just wiring. Skips (not fails) when the relevant API key is absent (`describe.skipIf(!process.env.VOYAGE_API_KEY)`). Runs in CI on push to `main` and on-demand via `workflow_dispatch`, not on every PR (`.github/workflows/e2e-release-check.yml`) — see `Docs/IMPLEMENTATION_NOTES.md` §Embedding for why it's decoupled from the PR gate | Vitest + test DB + real API key | `*.e2e.test.ts` next to source file |
| **Component** | React components in isolation | Vitest + Testing Library | `*.test.tsx` next to component |
| **Browser E2E** | Critical user flows (import → chat → get answer) | Playwright (later) | `e2e/` directory |

### What to Test (Prioritized)

**Always test:**
- Service layer business logic (this is where bugs hide)
- Zod schema validation (input validation is a security boundary)
- tRPC router handlers (integration tests with test DB)
- Data transformations (chunking, entity extraction, context assembly)

**Test when meaningful:**
- React components with meaningful interaction logic (not purely presentational)
- Custom hooks with state management logic

**Skip or defer:**
- Purely presentational components (a styled button with no logic)
- Third-party library wrappers with no custom logic
- E2E tests (add these after core features stabilize)

### Test File Convention

Unit and integration tests share the same `*.test.ts` suffix — there is no separate `.integration.test.ts` tier; every vitest config already runs both in the same default tier, splitting out only `*.e2e.test.ts` (real DB + real external API).

```
# Unit and integration tests both live next to source, same suffix
services/
  ├── import.service.ts
  └── import.service.test.ts          # Unit and/or integration tests

# Component tests live next to component
components/
  ├── EntityCard.tsx
  └── EntityCard.test.tsx
```

### Test Database

Integration tests use a dedicated test database. Docker Compose spins up Postgres with pgvector locally. Each test suite gets a clean schema via transaction rollback or truncation.

```typescript
// Example pattern: wrap each test in a transaction that rolls back
beforeEach(async () => {
  await db.execute(sql`BEGIN`);
});

afterEach(async () => {
  await db.execute(sql`ROLLBACK`);
});
```

### UI tests (Playwright)

```bash
pnpm --filter @questlog/web test:ui
```

Needs `pnpm install` and Docker, no `.env`. It starts this worktree's Postgres, recreates a `questlog_test_web` database, installs Chromium if missing, boots the API and Vite on ports derived from the worktree, and checks these screens at 375, 768 and 1280 px (seeded content, axe): the campaign list, the sources page and its load failure, the empty chat, a conversation, the session list, a session with text, an empty session and the docked panel, plus the conversation drawer at 1280 px. Then that a production build holds no access token. No paid API is called.

- Screenshots, to attach to UI PRs: `apps/web/screenshots/<page>-<width>.png`. Web fonts are blocked, so they show fallback fonts.
- CI runs these tests on a PR into `develop` or `main` that changes `apps/web`, `packages/ui` or `.github/workflows/ui-tests.yml`. It keeps the screenshots, of a failed run too, for 14 days in the `ui-screenshots` artifact on the run's page (PR → Checks → UI Tests → Summary). That artifact meets the screenshot requirement for UI PRs; nothing needs to be attached by hand.
- New serious or critical axe findings fail. Known ones are listed per test file (`KNOWN_A11Y_VIOLATIONS`, e.g. in `apps/web/e2e/sources.e2e.ts`); remove entries as they are fixed. `chat-and-sessions.e2e.ts` accepts none.
- Files are `*.e2e.ts`, so no Vitest tier runs them. The script is not called `test:e2e` because `turbo test:e2e` calls real paid APIs in the release check.

### Coverage Target

Aim for **high coverage on the service layer** (80%+). Don't chase a global coverage number — 80% on business logic is worth more than 95% that includes trivial getters.

---

## 5. Code Patterns

### 5.1 tRPC Router Pattern

Routers are thin. They validate input, call a service, and return the result.

```typescript
// routers/session.ts
import { z } from "zod";
import { router, protectedProcedure } from "../trpc";
import { sessionService } from "../services/session.service";

export const sessionRouter = router({
  create: protectedProcedure
    .input(z.object({
      campaignId: z.string().uuid(),
      title: z.string().max(200).optional(),
      content: z.string(),
    }))
    .mutation(({ input }) => {
      return sessionService.create(input);
    }),

  getById: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(({ input }) => {
      return sessionService.getById(input.id);
    }),
});
```

### 5.2 Service Pattern

Services own business logic. They receive validated input and return typed output. They call the DB layer and external APIs.

```typescript
// services/session.service.ts
import { db } from "../db";
import { sessions, entities } from "../db/schema";
import { embedContent } from "./rag.service";
import { extractEntities } from "./entity.service";

export const sessionService = {
  async create(input: CreateSessionInput): Promise<Session> {
    // 1. Insert session record
    const session = await db.insert(sessions).values(input).returning();

    // 2. Process content (async — don't block the response)
    void this.processContent(session.id, input.content);

    return session;
  },

  async processContent(sessionId: string, content: string): Promise<void> {
    // Chunk, embed, extract entities — runs in background
    await embedContent(content, { sourceType: "session", sourceId: sessionId });
    await extractEntities(content, { sessionId });
  },
};
```

### 5.3 Drizzle Schema Pattern

```typescript
// db/schema/sessions.ts
import { pgTable, uuid, text, timestamp, integer, jsonb } from "drizzle-orm/pg-core";
import { campaigns } from "./campaigns";

export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").references(() => campaigns.id).notNull(),
  sessionNumber: integer("session_number").notNull(),
  title: text("title"),
  summary: text("summary"),
  content: text("content").notNull(),
  tags: jsonb("tags").$type<string[]>().default([]),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
```

### 5.4 Frontend Feature Pattern

Each feature module exports a barrel file. Components use tRPC hooks directly.

```typescript
// features/session-log/hooks/useSessionNotes.ts
import { trpc } from "@/lib/trpc";

export function useSessionNotes(campaignId: string) {
  const utils = trpc.useUtils();

  const saveMutation = trpc.session.create.useMutation({
    onSuccess: () => {
      utils.session.list.invalidate({ campaignId });
    },
  });

  return { saveMutation };
}
```

### 5.5 Component-First UI Pattern (Milestone 4.5+)

**The rule: always reach for a shared component before touching a raw HTML element.**

Shared UI components are organized by kind, in `packages/ui/src/` (`@questlog/ui`, for any app) and `apps/web/src/components/` (website only). Use them everywhere. Do not spread style presets onto raw elements at a feature callsite — that is the old pattern.

**Directory layout:**

| Subdirectory | In `@questlog/ui` | In `apps/web/src/components/` | Add new components here when… |
|---|---|---|---|
| `buttons/` | Button, Chip | IconButton | Click target, toggle, tag-like affordance |
| `inputs/` | Textarea | FormField, Input, Select | Form primitive, labelled input |
| `surfaces/` | Card | EntityAvatar | Displayable container, entity representation |
| `feedback/` | — | Alert | Status message, notification (future: Toast, Banner) |
| `overlays/` | Modal | — | Portal, dialog, drawer over content |
| `layout/` | PageScaffold | — | Route-level page shell |
| `utilities/` | — | ErrorBoundary, PlaceholderPage | Non-visual behaviour wrapper |

Import from the file path directly: `@questlog/ui/buttons/Button.js` or `@/components/feedback/Alert.js`. There is no root barrel — imports always name the subdirectory so the component's kind is visible at the callsite.

#### Available shared components

| Component | Use for | Do NOT use |
|-----------|---------|------------|
| `Button` | Any clickable button with text | Raw `<button>` with `style={buttonAccent}` etc. |
| `IconButton` | Icon-only buttons (no visible text label) | Raw `<button>` with `style={iconButtonBase}` etc. |
| `Input` | Text/number/date/search inputs | Raw `<input>` with `style={inputField}` |
| `Select` | Dropdown/select controls | Raw `<select>` with duplicated input styles |
| `Textarea` | Multi-line text input | Raw `<textarea>` with duplicated input styles |
| `FormField` | Label + input + error layout | Manual `<label><span>...<input>` repetition |
| `Chip` | Tags, entity badges, source pills | Raw `<span>` with `style={chipBase}` |
| `Card` | Navigable/interactive card surfaces | Raw `<div>` + onMouseEnter style mutation |
| `Alert` | Inline error or warning messages | Raw `<div>` with `style={inlineAlertError}` |
| `EntityAvatar` | Entity initials/icon avatar | Raw `<div>` with `style={avatarStyle}` |
| `Modal` | Dialog chrome with scrim and focus trap | Inline dialog + overlay from scratch |
| `PageContainer` | Page max-width + padding wrapper | Raw `<div style={pageContainer}>` |
| `PageHeader` | Page title + subtitle + actions row | Raw `<h1>` + `<p>` + row div |

#### When adding new UI

1. Check `packages/ui/src/` and `apps/web/src/components/` first. If a component exists, use it.
2. If you need a variant that doesn't exist, add it to the existing component via a prop.
3. If genuinely new primitive territory, create a new component in the appropriate subdirectory (`buttons/`, `inputs/`, `surfaces/`, etc.) of `packages/ui/src/` if more than one app can use it, else of `apps/web/src/components/`. Write a test first.
4. Feature-level style files (e.g. `features/agent-chat/styles.ts`) are for layout and feature-specific presets only — not for redefining buttons, inputs, or chips.

#### Deferred components (add when first needed)

| Component | Add in |
|-----------|--------|
| `EmptyState` | M5.1 (entity pages) |
| `SkeletonBlock` | M9.2 (performance polish) |
| `Toast` / `useToast` | M10.4 (feedback collection) |

#### Style presets in `@questlog/ui/styles.js` are internal

After M4.5, `buttonAccent`, `iconButtonBase`, `chipBase`, etc. are **implementation details** of their respective components. Feature files should not import them directly. The exception is layout presets (`panelSection`, `panelSectionTitle`, `editorSurface`, etc.) which have no component wrapper and are still valid to use.

### 5.6 TipTap session editor (Milestone 4.1+)

- **Packages:** `@tiptap/react`, `@tiptap/react/menus` (`BubbleMenu`, `FloatingMenu`), `@tiptap/starter-kit`, `@tiptap/extension-placeholder`, `@tiptap/core` (types). Keep versions aligned (same minor as other `@tiptap/*` packages).
- **Storage:** Persist `sessions.content` as a JSON string of `editor.getJSON()` (not HTML). On load, pass `JSON.parse` into `useEditor({ content })` or parse failure → wrap plain text in a paragraph node.
- **Styles:** Shared presets live in `packages/ui/src/styles.ts` (`editorSurface`, `floatingMenu`, `floatingMenuDropdown`); ProseMirror defaults in `apps/web/src/index.css` under `.session-editor-root`.
- **Slash menu:** Implemented with `FloatingMenu` + `shouldShow` when the current line is exactly `/`; choosing an item deletes the slash and runs the appropriate `editor.chain()` command.

### 5.6 Error Handling Pattern

Use typed errors, not string messages. Services throw; routers catch and translate to tRPC errors.

```typescript
// lib/errors.ts
export class NotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} not found: ${id}`);
    this.name = "NotFoundError";
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

// In router middleware or error handler:
// NotFoundError → TRPCError({ code: "NOT_FOUND" })
// ValidationError → TRPCError({ code: "BAD_REQUEST" })
```

---

## 6. Guiding Principles

### Type Safety Is Non-Negotiable
The entire point of tRPC + Drizzle + Zod is end-to-end type safety. If you find yourself using `any`, `as unknown`, or suppressing TypeScript errors, stop and fix the types. The type system is your first line of defense against bugs.

### Thin Routers, Thick Services
Routers validate and delegate. Services contain logic. This makes testing easy (test services directly) and keeps the API layer clean. Never put business logic in a router handler.

### Co-locate, Don't Scatter
Tests live next to source files. Feature components live in feature directories. A developer (you, in 3 months) should be able to find everything related to a feature in one directory without grep.

### Fail Fast, Fail Loud
Validate at the boundary (Zod schemas on tRPC input). Throw typed errors when something is wrong. Don't silently swallow errors or return partial results without flagging them.

### Optimize Later
Don't add caching, connection pooling, query optimization, or any performance work until you have a working feature and can measure a real problem. Ship correct first, then make it fast.

### Commit Small, Commit Often
Each commit should be a single logical change that compiles and passes tests. "Add session schema and migration" is a commit. "Add session service with tests" is another. "Wire up session tRPC router" is a third. Don't bundle an entire feature into one commit.

### Leave a Trail
Write commit messages that explain *why*, not *what*. Add JSDoc comments to service methods that have non-obvious behavior. Use TODO comments sparingly but intentionally for known shortcuts: `// TODO: add pagination when session count exceeds 50`.

**Component doc comments follow the same WHY-not-WHAT bar, not a per-file default.** A `/** ... */` block above a component is warranted when there's a durable reason worth recording — a non-obvious constraint, a bug it structurally prevents, a decision that would otherwise get re-litigated (`DrillDownGridRow.tsx`'s shared-column-template comment is this: it explains *why* the constant is shared, not just *what* it contains). It is not a required header on every component — a component whose purpose is legible from its name, props, and body doesn't need one manufactured for consistency's sake. `.claude/agents/reviewer.md`'s comment-discipline check (short, WHY not WHAT, no ticket/incident narration, no rationale repeated verbatim at multiple call sites — collapse that into one wiki section or note (`AGENTS.md` § "Wrap-up files") plus a pointer) is the actual bar this applies against; this paragraph just names it as a rule that also covers component-level doc comments specifically, not only service methods.

---

## 7. Feature Completion Checklist

Run through this before merging **every** feature branch. This is your self-review since you don't have a second pair of eyes.

### Code Quality
- [ ] `pnpm turbo lint` passes with zero errors
- [ ] `pnpm turbo typecheck` passes with zero errors
- [ ] No `any` types, no `@ts-ignore`, no `eslint-disable` without a justifying comment
- [ ] No hardcoded secrets, API keys, or credentials
- [ ] Error cases are handled (not just the happy path)

### Tests
- [ ] All new service methods have unit tests
- [ ] All new tRPC endpoints have integration tests
- [ ] All tests pass: `pnpm turbo test`
- [ ] Tests cover both success and failure cases
- [ ] No skipped tests (`test.skip`) without a TODO and issue

### Types & Validation
- [ ] All tRPC inputs use Zod schemas (no unvalidated input)
- [ ] Shared types live in `packages/shared`, not duplicated
- [ ] Drizzle schema changes have a migration: `pnpm drizzle-kit generate`

### Database
- [ ] New migrations are generated and tested
- [ ] Migrations are idempotent (can run twice without error)
- [ ] No raw SQL unless Drizzle's query builder genuinely can't express it
- [ ] Indexes exist for columns used in WHERE clauses and JOINs

### Frontend (if applicable)
- [ ] Components handle loading, error, and empty states
- [ ] No layout shifts during data fetching (skeletons or placeholders)
- [ ] Accessible: semantic HTML, keyboard navigable, sufficient contrast
- [ ] Responsive: tested at desktop (1200px+) and tablet (768px) widths
- [ ] Used shared components from `@questlog/ui` and `apps/web/src/components/` (Button, IconButton, Input, FormField, Chip, Card, Alert, Modal, EntityAvatar) — no raw HTML elements with spread style presets at feature callsites (see §5.5)

### Before Merge
- [ ] `git diff main` — review every changed line yourself
- [ ] Run the full test suite one more time
- [ ] Commit history is clean (squash fixup commits)
- [ ] Update PRD.md if the implementation deviates from spec (spec stays in sync with reality)
- [ ] Check off this task in Docs/milestones/MILESTONES_V1_MCP.md
- [ ] Record any non-obvious decision in the wiki page or a note, as `AGENTS.md` § "Wrap-up files" says
- [ ] Write Docs/changelog.d/T-###.md (or a short slug) summarising what shipped
- [ ] If a new pattern was established, update DEVELOPMENT_GUIDE.md §5

---

## 8. Environment & Local Development

### Prerequisites
- Node.js 20+
- pnpm 9+
- Docker (for local Postgres)

### First-Time Setup
```bash
pnpm install
docker compose up -d                        # Postgres + pgvector on port 5433
cp .env.example .env                        # Fill keys; see .env.example
pnpm --filter @questlog/server db:migrate   # Journaled migrations (preferred)
pnpm dev                                    # Same as `pnpm turbo dev`
```

### Local URLs
- **Web UI:** http://localhost:5173
- **API:** http://localhost:3000 — tRPC: `http://localhost:3000/trpc`
- The web app calls the API by relative address; Vite forwards `/api` and `/trpc` to `API_PROXY_TARGET`, else `http://localhost:3000`. `pnpm dev` (turbo) does not pass that variable through, so set it on the web app's own dev script: `API_PROXY_TARGET=http://localhost:3001 pnpm --filter @questlog/web dev`
- Signing in to the web app needs `MCP_ACCESS_PASSPHRASE` in `.env`
- The deployed API serves the built website from its own address (`apps/server/Dockerfile`)

### Turborepo
- Root **Turborepo** (`turbo`) orchestrates `dev`, `build`, `test`, etc. `turbo.json` should keep `"$schema": "https://v{major}-{minor}-{patch}.turborepo.dev/schema.json"` in sync with the resolved version in `pnpm-lock.yaml`. After upgrading `turbo`, update the schema URL or run `npx @turbo/codemod migrate`.

### Troubleshooting: API won’t start / UI can’t connect
- **`EADDRINUSE` … `port: 3000`:** Another process is using port 3000 (often a previous `pnpm dev`). Free it: `lsof -i :3000` (macOS/Linux), then stop that PID. Or set `PORT=3001` (or similar) in `.env`, restart the server, and start the web app with `API_PROXY_TARGET` as under Local URLs.
- **“Failed to load campaigns”** in the browser usually means Vite is running but the Fastify server never bound to the port — fix the server terminal error first.

### Common Commands
```bash
pnpm turbo dev                    # Start all apps in dev mode
pnpm turbo build                  # Build all apps
pnpm turbo test                   # Run all tests
pnpm turbo lint                   # Lint all apps
pnpm turbo typecheck              # Type-check all apps
pnpm drizzle-kit generate         # Generate migration from schema changes (from server package / configured cwd)
```

### Environment Variables
```bash
# Full list: repo .env.example. Highlights:
DATABASE_URL=postgresql://questlog:questlog@localhost:5433/questlog
# PORT=3000                       # Optional; default 3000. If changed, set API_PROXY_TARGET for the web app.
MCP_ACCESS_PASSPHRASE=...
ANTHROPIC_API_KEY=sk-ant-...
VOYAGE_API_KEY=pa-...
```

---

## 9. AI-Assisted Development Notes

**Scope note:** this section and §10 describe *interactive* sessions — Alex working directly with Claude Code on something not tracked as a ticket (a fix, a chore, exploration). Ticket-pipeline work follows `Docs/tickets/EXECUTOR_ROUTINE.md` instead, which runs the TDD loop (`.claude/skills/tdd-loop/SKILL.md`) and review step (`.claude/agents/reviewer.md`) automatically — you don't need to invoke either by hand there.

Since you're using Claude for implementation, keep these patterns in mind:

### Starting a Coding Session
1. Reference this guide: "Read DEVELOPMENT_GUIDE.md for project conventions."
2. Reference the PRD: "Read PRD.md §4.X for the feature spec."
3. State the task clearly: "Implement the session service with TDD, following the patterns in the dev guide."

### What to Ask the AI to Do
- Write tests first, then implementation (enforce TDD)
- Follow the project structure (don't let it dump everything in one file)
- Generate Drizzle migrations alongside schema changes
- Run the test suite after implementation

### What to Verify Yourself
- Read the generated code — understand every line before committing
- Check that types flow end-to-end (tRPC input → service → DB → response)
- Verify the tests actually test meaningful behavior (not just "it doesn't crash")
- Make sure error handling exists and is tested

### Context to Provide Each Session
The AI doesn't remember previous sessions. At minimum, provide:
- This development guide
- The relevant PRD section
- The current file structure (`ls -R apps/server/src/ packages/core/src/`)
- Any relevant existing code (schemas, related services)

---

## 10. AI-Assisted Code Review Protocol

For interactive sessions, invoke the `/code-review` skill, or ask the AI to conduct a code review using this format directly. Paste this prompt verbatim:

```
Conduct a code review of all files changed in this task. For each file, evaluate:
1. Correctness — does it do what it's supposed to?
2. Consistency — do configs and imports agree across files? Do tsconfigs reference each other properly? Do package.json deps match actual imports?
3. Gaps — anything missing that will bite us in future milestones?
4. Pattern compliance — does it follow the patterns in DEVELOPMENT_GUIDE.md (thin routers, service layer, Zod validation)?

Organize findings by severity: Critical, High, Medium, Low.
For each finding, include: file path, line number, what the issue is, and why it matters.
After listing findings, explicitly call out any false positives — items that look like issues but are intentional decisions.
Then fix any Critical or High issues immediately, re-run tests/lint/typecheck, and confirm all green.
```

### What to expect from the review

The AI will flag both real issues and false positives. Common false positives in this stack:

- **`.js` extensions in TypeScript imports** — Correct for ESM with `moduleResolution: "bundler"`. TypeScript resolves `.js` → `.ts` at compile time.
- **Workspace package exports pointing to `./src/*.ts`** — Intentional for internal `workspace:*` packages. Vite and tsx consume raw TS source; no build step needed.
- **Missing build scripts on `packages/shared`** — Same reason. Only add a build script if the package is published externally.
- **Dependencies installed but unused** — May be scaffolding for the next task. Check Docs/milestones/MILESTONES_V1_MCP.md before removing.

### Severity definitions

| Severity | Description | Action |
|---|---|---|
| **Critical** | Will break tests, build, or runtime | Fix before any other work |
| **High** | Will cause bugs or fails silently in production | Fix in this PR |
| **Medium** | Best practice violation, future risk | Fix if low effort; otherwise create a chore/ branch |
| **Low** | Style, missing future-proofing | Defer unless trivially easy |

---

---

## 11. Spec-Anchored AI Development (SAAD)

### What It Is

Spec-Anchored AI Development (SAAD) is the governing methodology for all development on QuestLog. It is the explicit answer to the question: *how do you use an AI coding assistant on a non-trivial project without accumulating silent drift between what you intended to build and what actually exists?*

The methodology recognizes that AI assistants are powerful executors but weak navigators. They write correct code but forget context between sessions, re-litigate past decisions, invent solutions to solved problems, and skip documentation obligations unless explicitly instructed otherwise. SAAD addresses all of these failure modes with structure, not discipline.

### The Five Pillars

**1. Docs before code.**
Every feature implementation begins with a specification read. Before writing a single line of code, the AI reads the relevant PRD section, the area's wiki page or implementation notes (`AGENTS.md` § "Wrap-up files"), and DEVELOPMENT_GUIDE. The spec is the source of truth; the code is the expression of the spec. When they diverge, the spec is updated to match reality — not silently abandoned.

**2. AI as guided executor, not autonomous architect.**
The AI writes code, writes tests, and runs the review protocol. The human makes product decisions: which feature to build next, how to resolve ambiguity, what the UI should look like, which trade-off to accept. Under the ticket pipeline this boundary is enforced mechanically by `Docs/tickets/TICKET_SPEC.md`'s `Mockup:` field (visual direction supplied once, during planning — see below) and by the 🧠 gate in `CLAUDE.md`'s hard rules.

**3. Human gates on ambiguity.**
The pipeline replaced the old 🎨 (visual spec) gate with mockups: a ticket whose `Mockup:` field names a path is *not* visually gated — the mockup, generated by Alex in Claude Design during planning, is the answer (`Docs/mockups/README.md`). 🧠 (strategy discussion required) still stops the executor cold on that specific item: it skips it, files a gate-stub in `Docs/tickets/gated/` (`Docs/tickets/GATE_SPEC.md`) instead of leaving the gap to be rediscovered only in the morning report, and continues with whatever in the ticket doesn't depend on it (`CLAUDE.md` hard rules, `Docs/tickets/EXECUTOR_ROUTINE.md` Step 3). Resolving that gate-stub is an interactive `/ungate` session with Alex (`.claude/skills/ungate/SKILL.md`) — never something the executor decides on its own later. The cost of pausing for clarity is a few minutes; the cost of building the wrong thing is an entire session.

**4. Automated enforcement via CI.**
Good intentions drift. Automated gates do not. The CI workflow (`github/workflows/ci.yml`) enforces:
- No `test.only` or `test.skip` in merged code.
- A warning when code in `apps/` or `packages/` changes without a corresponding `Docs/` change.
- A hard failure when schema files change without a migration SQL file.
These are not perfect enforcement — they are forcing functions that surface the most common forms of drift.

**5. Closed feedback loop via mandatory doc updates.**
Every unit of work ends with a fixed set of doc update obligations: check off the task in `Docs/milestones/MILESTONES_V1_MCP.md`, record a non-obvious decision in the wiki page or a note (`AGENTS.md` § "Wrap-up files"), write a `changelog.d/` file, update `PRD.md` if spec diverged, and update this guide's §5 if a new pattern was established. For ticket work these are fixed fields in every ticket's "Definition of done" (`Docs/tickets/TICKET_SPEC.md`) and enforced by `EXECUTOR_ROUTINE.md` Step 7; for interactive work they're the PR template checklist. Each reinforces the other.

### The Single Encoding Point

`CLAUDE.md` at the repo root is the top-level pointer that encodes SAAD's hard rules for an AI agent — the ordered pointer map, the TDD hard rule, the 🧠/mockup gate distinction, and the autonomous-run branch rules. `Docs/tickets/EXECUTOR_ROUTINE.md` is the detailed, literal procedure the nightly executor follows (the scheduler's prompt is a two-line pointer that reads it fresh each run, so it's the live routine rather than a version-controlled mirror of one); this guide is the narrative reference for code patterns and conventions that both ticket work and interactive work draw on.

Every AI coding session reads `CLAUDE.md` first. If the methodology evolves, update `CLAUDE.md` — it is the canonical instruction set.

### Running the Audit

Two prior audits are the concrete template for what a full doc/code audit looks like in this repo — evidence-cited verdicts (`done-and-verified` / `done-unchecked` / `partial` / `absent`), not a re-reading of checkboxes: `Docs/archive/AUDIT_2026-07.md` (Milestones 1–3, build health, dead-weight inventory) and `Docs/archive/AUDIT_2026-07-M4.md` (Milestone 4). Run a new one the same way when code vs. spec drift needs checking: state vs. code inventory per task, doc-freshness pass across `Docs/`, and infrastructure gaps (CLAUDE.md, PR template, CI, CHANGELOG, Docs/milestones/MILESTONES_V1_MCP.md consistency).

---

*This is a living document. Update it when patterns evolve, new conventions are established, or lessons are learned from implementation.*
