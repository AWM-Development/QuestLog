# T-675 — Wiki pages: backend services

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-675-wiki-backend-pages
**Diff:** 7 new wiki pages, 2 edited wiki files, the notes index, one command file, 26 source files moved unchanged, changelog and this report
**Complexity tier:** none set (docs only)
**Strategy-gate flag:** yes (G-061, resolved)

## What shipped

Seven wiki pages say how the backend and its tools work today: MCP-tools, Entities, Lore-and-corrections, Encounters-and-items, Backend-packages, Website-sign-in and Board-and-observability. Notes were checked against the code; what is decided but not built is said to be so.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build` succeeded (replayed from the Turbo cache: a docs-only change). `pnpm test`:

```
ci                       Test Files 39 passed (39)   Tests 1835 passed (1835)
core                     Test Files 49 passed (49)   Tests  993 passed (993)
server                   Test Files 22 passed (22)   Tests  362 passed (362)
web                      Test Files 48 passed (48)   Tests  321 passed (321)
mcp                      Test Files 38 passed (38)   Tests  272 passed (272)
observability-dashboard  Test Files 16 passed (16)   Tests   79 passed (79)
observability            Test Files 11 passed (11)   Tests   66 passed (66)
ui                       Test Files  6 passed (6)    Tests   50 passed (50)
mcp-stdio                Test Files  3 passed (3)    Tests    7 passed (7)
Tasks: 9 successful, 9 total

@questlog/ci:test:  ✓ src/publish-wiki.test.ts (20 tests) 1662ms
@questlog/ci:test:  ✓ src/write-obligation.test.ts (8 tests) 153ms
```

## Exit condition check

- Tests, typecheck, lint: above.
- Every `## ` heading of the topic file and every source fragment is listed below (`T-771` has a `# ` heading).
- Every ticket or gate id in a source heading or file name is found by `grep -rn "<id>" Docs/wiki/`.
- Links in `Home.md` and `_Sidebar.md`: `publish-wiki.test.ts`, unedited.
- Sources moved with `git mv`: `git diff -M --stat origin/develop...HEAD` shows each as a rename with no changed line.

### Sources

| File and heading | Result |
| --- | --- |
| `backend-services.md`, "G-024 — Party as a real parent of campaigns, not a tag (2026-08-07)" | Kept: Entities. Dropped: "not yet built" for the column, which exists now; sharing across campaigns is still stated as not built |
| `backend-services.md`, "T-083 — `create_entity` lore-seeding + citation response (2026-08-05)" | Kept: Entities. Dropped: the post-merge correction as a story (its rule is kept), the TypeScript self-reference gotcha (a comment in the code holds it) |
| `backend-services.md`, "T-081 — Mark extracted entities as machine-proposed for review (2026-08-04)" | Kept: Entities (the `attributes` column). Dropped: the missing `metadata` column as history |
| `backend-services.md`, "T-079 — `ingest_text` entity-candidate staging (2026-08-02)" | Kept: Entities (detection runs before the tool answers). Dropped: the test-timing fix and the milestone checkbox |
| `backend-services.md`, "T-042 — Split `apps/server`'s domain layer into `packages/core` + `packages/mcp`, renamed `apps/mcp` → `apps/mcp-stdio` (2026-07-23)" | Kept: Backend-packages (why the split, the e2e test's place, export paths, test dependencies, migrations path). Dropped: the `turbo.json` ordering (gone), `passWithNoTests`, the Dockerfile manifests and `.claude`/`.cursor` rule edits (plain from the files), which packages hold `postgres` as a devDependency (no longer as written) |
| `backend-services.md`, "T-068 — `getByIdUnscoped` naming convention for MCP-reachable lookups (2026-08-01)" | Kept: MCP-tools |
| `backend-services.md`, "T-064 — Relocated MCP tool `description` strings into `content/tool-descriptions.ts` (2026-07-31)" | Kept: MCP-tools. Dropped: the count of 13 tools |
| `backend-services.md`, "T-078 — `entityService.detectCandidates` (2026-08-01)" | Kept in one line: Entities. Dropped: the cue order, span rules and file move, since product code no longer calls the guesser (drift 1) |
| `backend-services.md`, "T-075 — `correct_lore` preview: XOR of entityId/sourceId/chunkIds (2026-08-01)" | Kept: Lore-and-corrections |
| `backend-services.md`, "T-076 — `confirm_correct_lore` MCP tool (2026-08-02)" | Kept: Lore-and-corrections. Dropped: the payload fields and the `embedChunks` return type, plain from the code |
| `backend-services.md`, "T-080 — `confirm_ingest_entities` MCP tool (2026-08-02)" | Kept: Entities. Dropped: the `Transaction` type widening and the delete order in test helpers |
| `backend-services.md`, "G-021 — Entity-extraction algorithm quality: LLM-based, not heuristic (2026-08-03, extended 2026-08-08 by T-119)" | Kept: Entities, Lore-and-corrections |
| `backend-services.md`, "T-101 — Retrofit write-tool descriptions to the agent-interaction policy (2026-08-06)" | Kept: MCP-tools. Dropped: archive/unarchive being left out of the audit's list |
| `backend-services.md`, "G-023 — Inventory management design: "quick-action tools" as a named exception to `G-001` (2026-08-07)" | Kept: MCP-tools, Encounters-and-items |
| `backend-services.md`, "T-118 — Reusable LLM structured-extraction call pattern (2026-08-07)" | Kept: Lore-and-corrections. Dropped: "zero callers yet" and the alternatives weighed |
| `backend-services.md`, "G-025 — Superseded-lore history: `chunk_corrections` as the persisted audit trail (2026-08-08)" | Kept: Lore-and-corrections |
| `backend-services.md`, "T-054 — Observability API read endpoints (2026-08-11)" | Kept: Board-and-observability. Dropped: the post-merge `null` story and the commit that removed the column |
| `backend-services.md`, "T-141 — `apps/mcp-stdio` startup diagnostics: a bad `DATABASE_URL` isn't caught by the two steps the ticket's own Scope names (2026-08-12)" | Kept: Backend-packages. Dropped: the worktree database workaround |
| `backend-services.md`, "T-059 — Comment router's observability DB is wired lazily, not statically, into `apps/server` (2026-08-12)" | Kept: Board-and-observability. Dropped: the shared test database, the race and the `turbo.json` ordering (gone: `apps/server` has its own observability test database, `T-205`, and the page says so); "Alex must set the secret" (only that the checklist lacks it is stated) |
| `backend-services.md`, "T-143 — Inventory & wealth MCP tools: `transfer_item` needed a review pass to catch missing campaign scoping (2026-08-17)" | Kept: Encounters-and-items. Dropped: the review story; the claim that the transaction closes the race (drift 2) |
| `backend-services.md`, "G-032 — DM-only notes reuse the existing (previously dead) `dmNotes` column, not a new "revealed to party" model (2026-08-19)" | Kept: Entities. Dropped: "previously dead column" history |
| `backend-services.md`, "T-152 — `packages/shared/src/validators/index.ts` is a named-export barrel, not a wildcard re-export — a new validator silently resolves to `undefined` if you forget to list it (2026-08-19)" | Kept: Backend-packages, MCP-tools. Dropped: the suggestion of a future guard (built, next row but three) |
| `backend-services.md`, "G-031 — Continuity detection reuses `llm.service.ts` as its second consumer, `correct_lore` unchanged (2026-08-20)" | Kept: Lore-and-corrections. Dropped: ticket folder states |
| `backend-services.md`, "T-157 — Ticket-board read endpoint: stale Context files reference, and cache isolation for tests (2026-08-20)" | Kept: Board-and-observability. Dropped: the stale gate path |
| `backend-services.md`, "`packages/shared/src/validators/index.ts` barrel-export drift guard (2026-08-20)" | Kept: Backend-packages |
| `backend-services.md`, "G-047 — Ticket-board writable move actions: real git mutation, narrow to Backlog/Queue/Blocked, this codebase's first server-initiated git write (2026-08-22)" | Kept: Board-and-observability, as not built. Dropped: the note's "becomes writable" and the git write mechanism, which don't exist |
| `backend-services.md`, "G-048 — Board milestone status: aggregated from real ticket state, never from milestone-doc checkboxes (2026-08-22)" | Kept: Board-and-observability, as not built |
| `backend-services.md`, "T-163 — Continuity contradiction-detection service: two deviations from the ticket's literal text, both toward existing precedent (2026-08-22)" | Kept: Lore-and-corrections. Dropped: where the candidate type lives, plain from the code |
| `backend-services.md`, "G-033 — Cross-campaign entity borrowing: copy-once fork needs no change to the campaign-isolation guard (2026-08-22)" | Kept: Entities |
| `backend-services.md`, "G-036 — Stat block template format: HTML/CSS, one source for both markdown and image rendering (2026-08-22)" | Kept: Encounters-and-items. Dropped: image rendering from the same template as the plan (replaced by G-764) |
| `backend-services.md`, "G-037 — Live encounter mode: memory-only state, tool shape reframed to stateless utility actions (2026-08-22)" | Kept: Encounters-and-items. Dropped: the alternatives weighed |
| `backend-services.md`, "G-038 — Saved encounters: entity references + count, not duplicated entities; balancing split into G-049 (2026-08-22)" | Kept: Encounters-and-items |
| `backend-services.md`, "G-039 — Stat block image rendering: lightweight SVG renderer over headless Chromium; StorageProvider already solved caching (2026-08-22)" | Kept: Encounters-and-items, as replaced by G-764. Dropped: the renderer choice and cached images |
| `backend-services.md`, "T-164 — Continuity detection tool surface: source text recovered from `metadata`; `sessionService` gained a scoped lookup (2026-08-23)" | Kept: Lore-and-corrections, MCP-tools (scoping). Dropped: the review story of the session lookup |
| `backend-services.md`, "G-053 — Sub-entities are `parentEntityId`-linked `entities` rows, not `entityRelationships` edges; agent asks the user on name ambiguity (2026-08-27)" | Kept: Entities |
| `backend-services.md`, "T-173 — Saved encounters: `encounter_members` has no `campaign_id` of its own; FKs deliberately non-cascading; inputs capped (2026-10-02)" | Kept: Encounters-and-items |
| `backend-services.md`, "T-174 — `generate_encounter` matches monsters via a new type-filtered finder, merges duplicates, and confirms all-or-nothing (2026-10-02)" | Kept: Encounters-and-items |
| `backend-services.md`, "G-041 — Freeform-text detection generalizes now, via a pluggable registry (2026-08-25)" | Kept: Entities |
| `backend-services.md`, "T-183 — `getByName` only treats a tie as ambiguous across different parents; `AMBIGUOUS_ENTITY` mapping shipped ahead of T-184 (2026-08-27)" | Kept: Entities, MCP-tools. Dropped: "ahead of T-184", which has shipped |
| `backend-services.md`, "T-211 — MCP contract snapshot" | Kept: MCP-tools |
| T-091, "T-091 — OAuth `resource` is checked against this server's own URL (2026-12-26)" | Kept: Website-sign-in. Dropped: the smoke script's stand-in `resource` |
| T-150, "T-150 — partyId column on campaigns (2026-12-28)" | Kept: Entities. Dropped: the missing index, to be added with the first query |
| T-151, "T-151 — `sourceId`-scoped `query_lore` (2026-12-28)" | Kept: Lore-and-corrections |
| T-175, "T-175 — stat-block columns live on `entities` (2026-12-25)" | Kept: Encounters-and-items |
| T-176, "T-176 — stat-block template library (2026-12-26)" | Kept: Encounters-and-items. Dropped: why `setStatBlockTemplate` is separate from `update` (a comment in the code) |
| T-177, "T-177 — stat-block templates to markdown text (2026-12-27)" | Kept: Encounters-and-items (summarised). Dropped: entity decoding, emphasis and key-order details, left to the code and its tests |
| T-185, "T-185 — item template library (2026-12-27)" | Kept: Encounters-and-items |
| T-186, "T-186 — items made from a template (2026-12-27)" | Kept: Encounters-and-items |
| T-188, "T-188 — exact name matches are decided by name, not score (2026-12-25)" | Kept: Entities |
| T-189, "T-189 — re-parenting and the loop check (2026-12-25)" | Kept: Entities |
| T-190, "T-190 — `rule` entity type (2026-12-27)" | Kept: Entities |
| T-191, "T-191 — Editing and deleting saved encounters (2026-12-29)" | Kept: Encounters-and-items |
| T-200, "T-200 — Detectors register inside the registry module (2026-12-25)" | Kept: Entities. Dropped: widening `DetectorFn` later |
| T-201, "T-201 — party roster schema and service (2026-12-29)" | Kept: Entities (archiving closes the stint). Dropped: the transaction, import-direction and migration-test details |
| T-223, "T-223 — website session design (2026-12-25)" | Kept: Website-sign-in |
| T-224, "T-224 — website served by the API, and signing in to it (2026-12-25)" | Kept: Website-sign-in |
| T-228, "T-228 — Which commit is running (2026-12-24)" | Kept: Backend-packages |
| T-231, "T-231 — a confirm token only works for the tool that issued it (2026-12-27)" | Kept: MCP-tools. Dropped: the old three-argument signature |
| T-240, "T-240 — A tool's `inputSchema` must be a plain Zod object (2026-12-26)" | Kept: MCP-tools |
| T-259, "T-259 — The stdio server's entry check compares real paths (2026-12-29)" | Kept: Backend-packages |
| T-771, "T-771 — the MCP Apps test card" | Kept: MCP-tools |
| g-054-entity-text-limit, "g-054-entity-text-limit — Entity text can be up to 4,000 characters (2026-12-29)" | Kept: Entities, as not built |
| g-057-change-history, "g-057-change-history — One history for website and chat changes (2026-12-29)" | Kept: Entities, as not built |
| g-773-file-storage, "g-773-file-storage — Uploaded files go to object storage (2026-12-29)" | Kept: Lore-and-corrections, as not built |
| g-874-python-evals, "g-874-python-evals — Python measures answers first (2026-12-29)" | Kept: Lore-and-corrections, as not built |

Left as they are: `T-135` (T-677), `T-097` (T-676), and `T-203` (deleting a source), a backend fragment merged after the plan was written. The pages mention `delete_source` in one sentence.

### Drift found in the code, not fixed

1. `guessEntityType` and `findProperNounSpans` in `entity-candidate-detection.service.ts` are only used by test helpers.
2. `adjustWealth` and `transferItem` read and then write in a transaction without locking the row, which the note and the code comment say prevents a race.
3. `borrow_entity` copies no stat block fields, so a borrowed monster loses its stats.
4. The entity section of the assembled lore context reads `summary`, not `description`, and includes archived entities.
5. The server's Docker image does not install `gh`, which `board.list` calls.
6. `Docs/DEPLOY_SETUP_CHECKLIST.md` does not list `OBSERVABILITY_DATABASE_URL`.

### Links to moved files, left for T-181

- `Docs/implementation-notes/database.md` and `frontend.md`: a relative link to `backend-services.md` each, now broken.
- Code comments citing moved fragments: `apps/server/src/routes/web-auth.routes.ts`, `apps/server/src/server.ts`, `apps/web/vite.config.ts`, `knip.jsonc`, `packages/core/src/db/schema/tables.ts`, `entity.service.ts`, `stat-block-render.service.ts`, `packages/mcp/src/tools/update-entity.ts`, `packages/shared/src/validators/encounter.ts`.
- `packages/ci/src/scope-guard.test.ts` names `T-200.md` as sample data only.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Most of the time went into reading the services to check the notes. 0 retries.

## Anything Alex must decide

None.
