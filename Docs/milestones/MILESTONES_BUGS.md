# QuestLog — Bug Tracker

**Open work:** [the Bugs milestone on GitHub](https://github.com/AWM-Development/QuestLog/milestone/1). The items below without a checkbox are open there; this file keeps the reasoning (G-059).

**Location:** `Docs/milestones/MILESTONES_BUGS.md`
**Status:** CANONICAL task source for bug reports — ongoing, never "shipped". Unlike the versioned `MILESTONES_V1_*_MCP.md` docs, this one has no closing milestone and stays open indefinitely as new bugs are found.
**Created:** 2026-08-10, to hold Alex's first prod bug report (`ingest_text` 404) rather than force it into an unrelated version milestone.

## Why this doc exists

Every other milestone doc in `Docs/milestones/` tracks planned feature work for one version and closes when that version ships. Bugs found through normal use (prod testing, dogfooding) don't fit that shape — they're not scoped to a version, and they need a P0/P1/P2 triage lane separate from feature prioritization. This doc is that lane: one ongoing milestone, `M-BUG`, whose task list is just "bugs found, in report order." `ticket-writer` files each new bug directly here as a new `M-BUG.N` task instead of shoehorning it into whichever version happens to be in progress.

**Resolved gates going into this milestone:** G-045 (`Docs/tickets/gated/resolved/G-045-delete-source-tool-design.md`), resolved 2026-12-24 via `/ungate`, together with Alex: `delete_source` is a permanent delete with preview/confirm; entities stay, attached corrections go. Ticketed `T-203`. G-046 (`Docs/tickets/gated/resolved/G-046-ingest-text-idempotency-key-strategy.md`), resolved the same day: `ingest_text` recognizes repeated text server-side, with no client key. Ticketed `T-226`. [G-054](https://github.com/AWM-Development/QuestLog/issues/664), resolved 2026-12-29 via `/ungate`, together with Alex: an entity's `description` and `dmNotes` can each be up to 4,000 characters, and longer text can always be made shorter. Ticketed [T-900](https://github.com/AWM-Development/QuestLog/issues/900).
**Open gates:** none.

---

## Milestone M-BUG: Bug Tracker — ongoing, no version target

**Goal:** catch and fix defects found in shipped (dev/prod) behavior that aren't tied to a specific in-progress feature milestone. Each task here is one reported bug; new bugs are appended, not batched.

**Context:** No PRD section covers this — it's operational/defect tracking, not feature work.

### Tasks

- [x] **M-BUG.1 — `ingest_text` failing on QuestLog (prod): stale model string** (T-155)
  Every `ingest_text` call against prod fails immediately with a 404 `not_found_error` citing `model: claude-sonnet-4-20250514` — a decommissioned model ID hardcoded in `packages/core/src/services/llm.service.ts`'s `LLM_CONFIG`, used by every `callClaudeStructured`/`callClaude`/`callClaudeStreaming` call site including entity-candidate extraction (`entity.service.ts`'s `detectCandidates`, on `ingest_text`'s critical path). Other prod tools (`list_campaigns`, `create_campaign`, `get_source_status`) are unaffected, confirming the service itself is healthy and this is scoped to the one stale config value.
  Exit: `LLM_CONFIG.model` points at a currently-valid model ID; a live prod `ingest_text` call (or an equivalent manual verification against the deployed service) no longer 404s with `not_found_error`.

- [x] **M-BUG.2 — `ensure_database_provisioned` leaks `OBSERVABILITY_DATABASE_URL` past its own `DATABASE_URL` override** (T-156)
  Found live while working in a fresh worktree (2026-08-10). `scripts/db-readiness.sh`'s `ensure_database_provisioned()` sets only `DATABASE_URL` for its `pnpm --filter @questlog/observability db:migrate` child process; `packages/observability/src/db/migrate.ts`'s own connection-string resolution (`OBSERVABILITY_DATABASE_URL ?? DATABASE_URL ?? testDbUrl(...)`) puts `OBSERVABILITY_DATABASE_URL` first. Since T-131 made every fresh worktree inherit the primary checkout's `.env` — including a real, remote-Neon `OBSERVABILITY_DATABASE_URL` where one is set — that ambient var silently wins over the local override every time `session-start.sh` (either branch) provisions the `questlog_test_observability` database, so the migration runs against the remote Neon database instead of the local one, leaving the local test DB permanently unmigrated on every affected worktree since T-131 merged.
  Exit: `ensure_database_provisioned`'s migrate child process no longer inherits an ambient `OBSERVABILITY_DATABASE_URL`; a `session-start.sh` run with a differing `OBSERVABILITY_DATABASE_URL` set in the shell environment beforehand still migrates the local `questlog_test_observability` database, confirmed via `db_readiness_issue`.

- [x] **M-BUG.3 — `ingest_text` can silently succeed while returning an error to the caller** (T-159)
  Found while retrying `ingest_text` calls to work around M-BUG.1's stale-model 404 (2026-08-19). At least 3 calls that returned an error to the client had actually succeeded server-side (`get_source_status`: `status: "done"`) — the source, its chunks, and its embeddings were written, but the caller had no way to know, since the response that would have surfaced the `sourceId` was never returned. Root cause: `packages/mcp/src/tools/ingest-text.ts` calls `entityService.detectCandidates` (a synchronous, awaited LLM call for entity-candidate extraction) *after* the source row already exists and its embed pipeline has already been fired off — if `detectCandidates` throws for any reason, the whole handler throws and the caller sees a generic tool-execution error, never learning the source was written. A client retrying on that error then creates a duplicate source with identical content, later surfacing as spurious extra `sourceId`s in `create_entity`'s `citations` array. `list_sources`/`delete_source` (both absent) and `ingest_text` idempotency keys were suggested in the report as follow-up hardening but are out of this ticket's scope.
  Exit: a failure in `detectCandidates`/its candidate-preview step no longer prevents `ingest_text`'s response from reporting `source.id`/`source.status` once the source has been written; `entityCandidates` degrades to `null` on that failure instead of the whole call throwing.

- [x] **M-BUG.4 — `list_sources` MCP tool** (T-160)
  Follow-up to M-BUG.3: duplicate sources created by that bug were only discoverable incidentally, via unexpectedly numerous `sourceId`s in `create_entity`'s `citations` array — there was no way to list a campaign's sources at all. `sourceService.listByCampaign` and `ListSourcesInput` already existed, unused; this wires them into a new `list_sources` tool.
  Exit: `list_sources` returns a campaign's sources (id/name/type/status/sizeBytes/createdAt/updatedAt, no raw `metadata`/`storageKey`), scoped to `campaignId`.

- **M-BUG.5 — `delete_source` MCP tool** ([T-203](https://github.com/AWM-Development/QuestLog/issues/602))
  Follow-up to M-BUG.3: no way exists to actually remove an orphaned/duplicate source once found (M-BUG.3's workaround was `correct_lore`-superseding its chunks, not deleting the row). Resolved via `G-045`: permanent delete with preview/confirm. Also fixes the existing `sourceService.delete`, which the web app uses and which fails partway on any source with entities attached.
  Exit: confirming a delete removes the source, its chunks and its attached corrections in one transaction; entities survive with their source link cleared; the web delete works on a source with entities.

- **M-BUG.6 — `ingest_text` recognizes repeated text** ([T-226](https://github.com/AWM-Development/QuestLog/issues/624))
  Follow-up to M-BUG.3: defense in depth for the remaining case M-BUG.3's fix doesn't cover — a response genuinely lost in transit (not a server bug) still leaves a client unable to tell whether a retry will duplicate. Resolved via `G-046`: the server compares text, per campaign, with no client-supplied key.
  Exit: resending the same text returns the existing source instead of creating another; a repeated chunk of a split document is stored once and processing starts once.

- [x] **M-BUG.7 — `packages/observability/src/cli.ts` never loads `.env`, silently no-op'ing local ingestion** (T-182)
  Found while diagnosing a "graceful degradation" warning that turned out not to be the intended no-secret-provisioned case (2026-08-24). `db/migrate.ts` calls `dotenv.config({ path: "../../.env" })` before resolving `OBSERVABILITY_DATABASE_URL`; `cli.ts` (the `ingest` script) never does, so it only sees the var when the invoking shell has separately exported it — not merely when `.env` has it. A bulk audit found only 1 of 94 local `*.usage.json` cost-report artifacts had ever actually reached the observability DB despite `.env` carrying a valid `OBSERVABILITY_DATABASE_URL` in every affected worktree since T-131; the missing 93 (plus the pre-existing empty-run artifact, already present) were backfilled manually the same day.
  Exit: see `Docs/tickets/done/T-182-observability-cli-missing-dotenv-config.md`.

- **M-BUG.8 — Entity `description` has no supported reorder/mid-document-insert path once content-heavy** ([T-183](https://github.com/AWM-Development/QuestLog/issues/588), [T-184](https://github.com/AWM-Development/QuestLog/issues/589), [T-189](https://github.com/AWM-Development/QuestLog/issues/594))
  Reported by Alex (2026-08-27): `get_entity` returns one flat `description` field per entity. For content-heavy entities (dungeons, keeps, long-running locations) it grows past a few thousand characters session by session, and once it does there's no supported way to reorder it or insert into the middle — only `update_entity`/`confirm_update_entity` (full overwrite, capped at 2,000 chars — can't hold a long-form document) and `append_entity_note` (tail-only append) exist as write paths. `correct_lore` doesn't help: it supersedes ingested/chunked source content via `sourceId`, not an entity's `description`, and directly-created entities (`sourceId: null`) have nothing for it to target. The only current full workaround is archive the entity + recreate it + rebuild the description via sequential ordered `append_entity_note` calls — which mints a new entity id (breaking anything referencing the old UUID by reference), has no built-in audit trail linking old→new, and is still bounded by `append_entity_note`'s own per-call cap during rebuild. Two narrow fixes (raising/removing the `update_entity` cap; a position-aware `insert_entity_note`) were considered and rejected during ticket-writer triage in favor of the real underlying gap: a content-heavy entity like a dungeon needs its rooms/sections to be individually addressable and queryable in their own right (so "the party is in the entrance hall" resolves to the right room under the right parent), not paragraphs within one growing blob. See `Docs/tickets/gated/G-053-composable-sub-entities.md`.
  Interim practice until this resolves: flag out-of-order content with a `[PLACEMENT NOTE]` block at the insertion point rather than attempting a live reorder; batch any actual reordering into a deliberate archive+recreate pass (not mid-session) once placement notes accumulate.
  Follow-up (2026-10-01), from the Ash Keep field report (`Docs/archive/FIELD_REPORT_ASH_KEEP_2026-10.md`): T-184 sets `parentEntityId` only at creation, so existing entities can't be moved under a parent. `T-189` adds it to `update_entity`/`confirm_update_entity`. Whether the 2,000-char cap should change once content is split into child entities is `G-054` (not a blocker for any ticket here). Typed connections between rooms, entity-content search and multi-entity change sets are v1.9 feature work (`G-055`–`G-057`, `Docs/milestones/MILESTONES_V1_9_MCP.md`), not part of this bug.
  Follow-up (2026-12-29), from G-054: [T-900](https://github.com/AWM-Development/QuestLog/issues/900) raises the limit on an entity's text to 4,000 characters.

- [x] **M-BUG.9 — `get_entity` by name silently returns a different entity when the named one doesn't exist** (T-188)
  Found in the Ash Keep field report (2026-10-01, `Docs/archive/FIELD_REPORT_ASH_KEEP_2026-10.md` § item 6): `get_entity({ name: "Ash Keep — Caldera Heat" })`, before that entity existed, returned the existing "Ash Keep" location. `entityService.getByName` returns the highest trigram score ≥ `FUZZY_THRESHOLD` (0.4) with no exact/fuzzy signal, so a fetch-then-update agent loop writes to the wrong entity. T-183's `AmbiguousEntityError` covers only cross-parent ties, not this. Blocked on T-184 only to avoid conflicting edits to the same function.
  Exit: see `Docs/tickets/backlog/T-188-get-entity-match-quality.md`.

- **M-BUG.10 — No entity type for campaign-specific rules/mechanics** ([T-190](https://github.com/AWM-Development/QuestLog/issues/595))
  Found in the Ash Keep field report (2026-10-01): a dungeon-wide "Caldera Heat" rule had to be stored as a `location`. Adds `rule` to `ENTITY_TYPES`. Also fixes `LIST_ENTITIES_DESCRIPTION`'s stale type list (it omits `pc`/`monster`).
  Exit: see [T-190](https://github.com/AWM-Development/QuestLog/issues/595).

- **M-BUG.11 — Blocked and won't-fix reports are stored as shipped** ([T-222](https://github.com/AWM-Development/QuestLog/issues/620))
  Found while reviewing #328 (2026-12-24): `inferReportType` looks for text the report templates don't produce.
  Exit: see [T-222](https://github.com/AWM-Development/QuestLog/issues/620).

- [x] **M-BUG.12 — The database readiness check misses unapplied migrations** (T-227)
  Found while reviewing #335 (2026-12-24): one applied migration is enough to be called ready. Must merge before the cloud routine is turned back on.
  Exit: see `Docs/tickets/done/T-227-database-readiness-check.md`.

- **M-BUG.13 — A confirm token only works for the tool that issued it** ([T-231](https://github.com/AWM-Development/QuestLog/issues/629))

- **M-BUG.14 — Five MCP tools publish an empty input schema** ([T-240](https://github.com/AWM-Development/QuestLog/issues/638))
  Found while reviewing #376 (2026-12-25): `update_entity`, `get_entity`, `ingest_text`, `correct_lore` and `encounter` tell the calling model nothing about their arguments except in prose.
  Exit: see [T-240](https://github.com/AWM-Development/QuestLog/issues/638).

- **M-BUG.15 — `borrow_entity` drops a monster's stat block** ([T-238](https://github.com/AWM-Development/QuestLog/issues/636))
  Found while reviewing #376 (2026-12-25).
  Exit: see [T-238](https://github.com/AWM-Development/QuestLog/issues/636).

- **M-BUG.16 — `sync-diff-stats` never loads `.env`** ([T-239](https://github.com/AWM-Development/QuestLog/issues/637))
  Found while reviewing #378 (2026-12-25): the gap M-BUG.7 describes, in the package's other script.
  Exit: see [T-239](https://github.com/AWM-Development/QuestLog/issues/637).

- [x] **M-BUG.17 — A review comment with a footer counts as no review** (T-241)
  Found closing the 2026-12-25 shift: the record called #377 unreviewed after it had passed.
  Exit: see `Docs/tickets/done/T-241-review-verdict-with-footer.md`.

- **M-BUG.18 — Stat-block numbers too large for the database give a raw error** ([T-243](https://github.com/AWM-Development/QuestLog/issues/641))
  Found while reviewing #376 (2026-12-25).
  Exit: see [T-243](https://github.com/AWM-Development/QuestLog/issues/641).

- **M-BUG.19 — A second UI test run can still replace the first one's database** ([T-244](https://github.com/AWM-Development/QuestLog/issues/642))
  Found while reviewing #380 (2026-12-25).
  Exit: see [T-244](https://github.com/AWM-Development/QuestLog/issues/642).

- **M-BUG.20 — Labels on the chat and session screens don't match what they show** ([T-254](https://github.com/AWM-Development/QuestLog/issues/652))
  Found while reviewing #394 (2026-12-25).
  Exit: see [T-254](https://github.com/AWM-Development/QuestLog/issues/652).
- **M-BUG.21 — `get_entity` doesn't say that `exact` skips archived entities** ([T-256](https://github.com/AWM-Development/QuestLog/issues/654))
- **M-BUG.22 — The local MCP server may exit silently from a path with a space or symlink** ([T-259](https://github.com/AWM-Development/QuestLog/issues/657))
- **M-BUG.23 — Removing a worktree leaves its stopped database behind** ([T-262](https://github.com/AWM-Development/QuestLog/issues/660))

**Noted but deferred — not a ticket yet:**
- **`create_entity` lore seeding reportedly cites superseded chunks** (Ash Keep field report, 2026-10-01, § item 6: "cited chunks from three sources already superseded with correct_lore"). Didn't reproduce from code reading: both search paths `createSeeded` uses filter `status = "superseded"` (`search.service.ts` vector search; `context.service.ts` keyword search). Most likely explanation: the citations were *non-superseded* chunks from the same three sources (`correct_lore` supersedes chunks, not whole sources, and citations name the source). Next step: reproduce against prod campaign `ef055f1b-c27f-4888-927d-e45eb4633241` by checking the cited `chunkId`s' `status` (a direct read-only DB query, or `get_chunk_history` once prod is on a build that ships it). If any is actually `superseded`, file it as M-BUG.N with that chunk id as the repro.
