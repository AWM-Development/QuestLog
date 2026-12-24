# T-203 — delete_source MCP tool (permanent, preview/confirm)

Milestone ref: M-BUG.5 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P2

Branch: feat/m-bug/t-203-delete-source-mcp-tool

Context files (load ONLY these):
  - packages/core/src/services/source.service.ts, packages/core/src/services/source.service.test.ts (`delete`/`replace` — today neither atomic nor campaign-scoped)
  - packages/core/src/db/schema/tables.ts (`sources`, `chunks`, `chunkCorrections`, `entities`, `writeRequests`)
  - packages/core/src/services/write-request.service.ts (claim/confirm semantics)
  - packages/core/src/services/chunk-history.service.ts, packages/mcp/src/tools/confirm-correct-lore.ts (how a correction's chunks and history row are written)
  - packages/core/src/services/import.service.ts (status transitions while processing)
  - packages/core/src/services/storage.service.ts (`deleteFile`), packages/mcp/src/tools/types.ts (`ToolDeps.storage`)
  - packages/mcp/src/tools/archive-entity.ts, packages/mcp/src/tools/confirm-archive-entity.ts (preview/confirm precedent)
  - packages/mcp/src/tools/confirm-ingest-entities.ts (sets `entities.sourceId`)
  - apps/server/src/routers/source.ts, apps/server/src/routers/source.test.ts (existing callers of `delete`/`replace`)
  - packages/shared/src/validators/mcp.ts, packages/shared/src/validators/index.ts
  - packages/mcp/src/server.ts, packages/mcp/src/content/tool-descriptions.ts, packages/mcp/src/content/onboarding-instructions.ts
  - packages/mcp/src/tools/campaign-scoping.test.ts
  - .claude/rules/mcp.md

## Relevant background

excerpted from `Docs/tickets/gated/resolved/G-045-delete-source-tool-design.md`
§ Resolution, as of 2026-12-24

Deleting a source is permanent and goes through preview/confirm. Its chunks
go with it, including corrections attached to it. Entities always stay; only
their link to the source is cleared. The existing `sourceService.delete`
removes chunks and the source in two separate statements, and the second one
fails on `entities.source_id` whenever an entity was confirmed from that
source, leaving a source with no chunks.

Mockup: none

Runner: claude-code

Model: sonnet

Scope:

  - **Rework deletion in `source.service.ts`** around one shared internal
    routine that runs in a single transaction and:
    1. locks the source row (`FOR UPDATE`);
    2. throws `ValidationError` if the source is being processed: status
       `extracting`, `chunking` or `embedding`, with `updatedAt` less than one
       hour ago. An older one is treated as stuck and may be deleted, so a
       crashed ingest can be cleaned up. `pending`, `done` and `error` are
       always deletable;
    3. deletes `chunk_corrections` rows whose `createdChunkIds` include any of
       this source's chunks. A correction whose replacement text lives outside
       this source is kept, even if it superseded chunks here;
    4. sets `entities.sourceId` to null wherever it names this source. Nothing
       else on the entity changes, including `attributes`;
    5. expires (`expiresAt` = now) every unclaimed, unconfirmed
       `write_requests` row in the campaign whose payload `sourceId` is this
       source, so a pending `ingest_entities` or `correct_lore` preview fails
       with the normal not-found error;
    6. deletes the chunks, then the source.
  - **Two entry points**, per `.claude/rules/mcp.md` "Campaign-scoped ID
    lookups": `delete(db, { campaignId, id, ... })` for the MCP tool, throwing
    `NotFoundError` when absent or in another campaign and accepting a
    `Transaction`; and `deleteUnscoped(db, id)` for the tRPC router, which
    stays idempotent for a missing source. `replace` uses the latter and
    becomes atomic with its insert. Update the router's calls.
  - **`previewDelete(db, { campaignId, id })`** returns `{ source: { id, name,
    type, status, createdAt }, chunkCount, entities: [{ id, name, type }],
    corrections: [{ id, correctionText, createdAt }] }`, and throws the same
    errors `delete` would. `corrections` is exactly the set step 3 removes.
  - **`delete_source`** (preview). Input: `campaignId`, `sourceId`. Writes
    nothing except the `write_requests` row; returns the token and the
    preview above.
  - **`confirm_delete_source`**. Input: `token`. Deletes inside the confirm
    transaction. If a correction would now be removed that the preview did
    not show, throw `ValidationError` asking for a new preview and delete
    nothing. After the transaction commits, remove the uploaded file with
    `storage.deleteFile` when the source had a `storageKey`; log a failure
    there without failing the call. Returns the deleted source's id and name,
    chunk count, unlinked entity ids and removed correction ids.
  - **Descriptions and onboarding prose** for both tools. `delete_source`'s
    description must say that deletion is permanent and entities are kept, and
    tell the model to summarize the preview before confirming, including any
    correction text that would be lost.

Out of scope: Soft delete, restore, or any new source status. Deleting
  entities along with their source. Bulk deletion or automatic duplicate
  detection. Idempotency keys for `ingest_text` — `G-046`. Any web UI change.
  Removing the stored file on the web `delete`/`replace` paths. Rewriting
  saved conversation citations, `attributes.extractedFrom`, or
  `attributes.seededFrom`, which stay as historical references.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `source.service.test.ts`: deleting a source with an entity attached
    removes the source and chunks and leaves the entity unchanged apart from
    a null `sourceId`; a failure partway through leaves everything in place;
    a source in `embedding` updated just now is refused, one last updated two
    hours ago is deleted; a correction attached to the source is removed with
    its history row, while one whose replacement text lives elsewhere is
    kept; another campaign's source throws `NotFoundError`
  - tool tests: `delete_source` changes nothing and reports the right chunk
    count, entities and correction text; confirming deletes and a second
    confirm of the same token fails; a correction added between preview and
    confirm makes confirm fail with nothing deleted; a pending
    `ingest_entities` token for the deleted source returns a structured
    not-found error; the stored file is gone, and a storage failure does not
    fail the call
  - `source.test.ts` (router): web `delete` and `replace` both succeed on a
    source that has an entity attached
  - after confirming, `list_sources` omits the source and `query_lore`
    returns none of its text
  - `campaign-scoping.test.ts` passes unmodified; onboarding, tool-description
    and validator-barrel drift tests pass with both tools registered

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
