# T-676 — Wiki pages: database

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-676-wiki-database-pages
**Diff:** 3 new wiki pages, 3 edited wiki files, the notes index, one command file, 3 source files moved unchanged, changelog and this report
**Complexity tier:** none set (docs only)
**Strategy-gate flag:** yes (G-061, resolved)

## What shipped

Three wiki pages say how the database, lore search and test databases work today: Database-and-migrations, Lore-search and Test-databases. Board-and-observability gained a section on the observability store. Notes were checked against the code.

## Test evidence

`pnpm lint && pnpm typecheck && pnpm build` exited 0, replayed from the Turbo cache (a docs-only change). `pnpm test` exited 0:

```
ci                       Test Files 40 passed (40)   Tests 1866 passed (1866)
core                     Test Files 49 passed (49)   Tests 1024 passed (1024)
server                   Test Files 22 passed (22)   Tests  362 passed (362)
web                      Test Files 48 passed (48)   Tests  330 passed (330)
mcp                      Test Files 38 passed (38)   Tests  275 passed (275)
observability-dashboard  Test Files 16 passed (16)   Tests   79 passed (79)
observability            Test Files 11 passed (11)   Tests   65 passed (65)
ui                       Test Files  6 passed (6)    Tests   50 passed (50)
mcp-stdio                Test Files  3 passed (3)    Tests    7 passed (7)
Tasks: 9 successful, 9 total
✓ src/publish-wiki.test.ts (20 tests) 7272ms
```

No failing test came first: a docs-only ticket.

## Exit condition check

- Tests, typecheck, lint: above.
- Every `## ` heading of the three sources is listed below.
- Every ticket or gate id in a kept heading is found by `grep -rn "<id>" Docs/wiki/`.
- Links in `Home.md` and `_Sidebar.md`: `publish-wiki.test.ts`, unedited.
- Sources moved with `git mv`: `git diff -M --stat origin/develop...HEAD` shows each as a rename with no changed line.

### Sources

No database, search or test-database fragment newer than the plan was found. `T-779.md` (what Turbo hashes for tests) is build tooling and was left.

| File and heading | Result |
| --- | --- |
| `database.md`, "Session notes (T-012 investigation, won't-fix) — 2026-07-16" | Kept: Lore-search (the trigram filter and `word_similarity`'s argument order), with the campaign indexes of `T-014`. Dropped: "no `campaign_id` index anywhere" (`T-014` added them), the multi-user forecast, the old `apps/server` path |
| `database.md`, "Database Migrations" | Kept: Database-and-migrations (journal and never `push`, vector size, write requests and the claim, declaring indexes). Dropped: the `0006` snapshot repair, the 1536 to 1024 history and the drop-your-volume advice, the three-argument `confirm`, `log_session` wiring still to come |
| `database.md`, "Database" | Kept: Database-and-migrations (postgres.js; `status` drives import processing; `metadata`), Test-databases (`createTestDb`). Dropped: `metadata.extractionError` (the code writes `errorReason`), `StorageProvider` and `createMemoryStorage` (uploaded files are on Lore-and-corrections), `processSource` being idempotent (not checked, and not needed for the page) |
| `database.md`, "G-008 — Test-database topology resolved: uniform per-package, plus per-worktree isolation (2026-07-29)" | Kept: Test-databases. Dropped: the reversal story, `T-072` as planned work (replaced by `T-154`) |
| `database.md`, "T-071 — Uniform per-package test databases; `turbo.json`'s cross-package `dependsOn` deleted (2026-07-29)" | Kept: Test-databases. Dropped: the three-database list and `TEST_DB_NAMES_CI` details, the old workflow steps, the `apps/server` `globalSetup` comment fix |
| `database.md`, "T-027 — Test-DB infrastructure isolation model (2026-07)" | Kept: Test-databases (including its `###` on `T-043` and the two cleanup methods). Dropped: the `testDbUrl` consolidation story, the sandbox edit restriction, the relative-path `globalSetup` note (a comment in each config holds it) |
| `database.md`, "G-003 — Observability data storage location (2026-07-26)" | Kept: Board-and-observability. Dropped: the list of tickets to come |
| `database.md`, "T-053 — Observability store: schema, package, and ingestion (2026-07-30)" | Kept: Board-and-observability (own URL check; command line ingestion), Test-databases (Turbo's variable filtering, one list of names). Dropped: the bash 3.2 note (a comment in `test-db-names.sh` holds it), the reverted `turbo.json` change |
| `database.md`, "G-018 — Remote-sandbox DB provisioning: hardened in place, not moved to Neon (2026-07-31)" | Kept: Test-databases |
| `database.md`, "T-098 — Remote-sandbox DB bootstrap hardening (2026-07-31)" | Kept: Test-databases (the verification gate). Dropped: the `dpkg` heal and the PGDG fallback (installs are now `scripts/cloud-setup.sh`, which builds pgvector), the line-count miss, the retracted finding, the addendum's story |
| `database.md`, "T-060 — Fixed the FK-violation race in `global-setup.test.ts`'s truncation tests (2026-07-31)" | Kept: Test-databases. Dropped: the reproduction and verification story |
| `database.md`, "T-099 — Isolate truncate-lock tests + worktree `QUESTLOG_PG_PORT` under turbo (2026-08-01)" | Kept: Test-databases |
| `database.md`, "T-108 — `runner` dimension on `ticket_runs` (2026-08-08)" | Kept: Board-and-observability. Dropped: the one-time backfill, `T-109` as work to come |
| `database.md`, "T-156 — `ensure_database_provisioned`'s fix isn't `unset` — it's pre-setting the var (2026-08-11)" | Kept: Test-databases |
| `database.md`, "T-154 — Per-worktree Postgres port derived from cwd, not exported by a separate script (2026-08-09; redesigned and merged 2026-08-20)" | Kept: Test-databases. Dropped: the incident history, the rejected shared instance beyond its one-line reason, `.env` copying (`T-131`, session setup), the landing story |
| `database.md`, "T-171 — `entityService.create`/`update`'s conditional `db.transaction()` doesn't compose with a raw `BEGIN`/`ROLLBACK` test wrapper (2026-08-23)" | Kept: Test-databases |
| `T-097.md`, "T-097 — `hnsw.iterative_scan` closes the campaign-filtered recall cliff (2026-12-25)" | Kept: Lore-search. Dropped: the reproduction figures, the shared columns with `keywordSearch` (plain from the code) |
| `T-205.md`, "T-205 — a database per lane (2026-12-24)" | Kept: Test-databases. Dropped: hash details, UI test ports and the `test-setup.ts` load fix (test tooling, not databases) |

### Drift found in the code, not fixed

1. `apps/server/package.json` has a `db:push` script, against the rule never to push.
2. The migration guard's message in `.github/workflows/ci.yml` names `apps/server/src/db/migrations`; migrations are in `packages/core`.
3. `global-setup.ts` says it truncates every application table; `TABLES_IN_DELETE_ORDER` lacks the three `mcp_oauth_*` tables.
4. `packages/mcp` and `apps/mcp-stdio` both use `questlog_test_mcp`, both empty it at start, and Turbo can run them together, though `G-008` decided one database per package.
5. `.claude/rules/db.md` says `global-setup.ts` truncates between test files; it runs before them.
6. A comment in `.claude/hooks/session-db-remote.sh` names `apps/server/src/db/migrate.ts`.
7. No query found can use `entities_name_trgm_idx`.

### Links elsewhere to the moved files, left for T-181

- `Docs/implementation-notes/pipeline-executor.md` and `tooling-infra.md` link `database.md`.
- `packages/core/src/services/search.service.ts` and `packages/core/src/db/lore-search-timings.ts` name `Docs/implementation-notes.d/T-097.md`.
- `Docs/archive/implementation-notes/T-231.md` and the resolved `G-040` gate name `Docs/implementation-notes/database.md`.
- The moved `database.md` links `README.md`, which is not in the archive folder.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass. 0 retries.

## Anything Alex must decide

None.
