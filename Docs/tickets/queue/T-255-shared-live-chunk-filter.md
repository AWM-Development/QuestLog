# T-255 — One filter for a campaign's live chunks

Milestone ref: none — follow-up from the review of T-097 (#395)

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Self-filed: cleanup

Branch: chore/m-mcp/t-255-shared-live-chunk-filter

Context files (load ONLY these):
  - packages/core/src/services/search.service.ts (`liveCampaignChunks`)
  - packages/core/src/services/search.service.test.ts
  - packages/core/src/services/continuity.service.ts
  - packages/core/src/services/source.service.ts
  - apps/mcp-stdio/src/query-lore.e2e.test.ts
  - Docs/implementation-notes.d/T-097.md

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. Use `liveCampaignChunks` where `continuity.service.ts` and `source.service.ts` still write the same filter by hand, if what they match stays exactly the same. Leave and explain any that differs.
  2. The `hnsw.iterative_scan` test in `search.service.test.ts` would still pass if the setting were applied after the query. Make it, or the score-order test beside it, fail in that case.
  3. Cut the comment on that setting in `search.service.ts` to a pointer to the T-097 note.
  4. `query-lore.e2e.test.ts` wraps code that opens its own transaction in `BEGIN`/`ROLLBACK`, which doesn't isolate it. Clean up with `deleteCampaignTree`, as `search.e2e.test.ts` does.

Out of scope: Any change to what a query returns.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - moving the setting after the query makes a test fail
  - the hand-written filter is gone from both services, or the report says why one stays

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: the wrap-up files in `AGENTS.md` and a ticket report. No milestone box.
