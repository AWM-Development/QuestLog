# T-226 — ingest_text recognizes repeated text

Milestone ref: M-BUG.6 (`Docs/milestones/MILESTONES_BUGS.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P2

Branch: feat/m-bug/t-226-ingest-text-duplicate-detection

Context files (load ONLY these):
  - packages/mcp/src/tools/ingest-text.ts, packages/mcp/src/tools/ingest-text.test.ts
  - packages/core/src/services/source.service.ts, packages/core/src/services/source.service.test.ts (`createFromText`, `appendContent`)
  - packages/core/src/services/import.service.ts (`processSource` — status transitions, and the `metadata` merge that must not drop the new keys)
  - packages/core/src/db/schema/tables.ts (`sources`)
  - packages/mcp/src/content/tool-descriptions.ts, packages/mcp/src/content/tool-descriptions.test.ts
  - .claude/rules/mcp.md

## Relevant background

excerpted from `Docs/tickets/gated/resolved/G-046-ingest-text-idempotency-key-strategy.md`
§ Resolution, as of 2026-12-24

When a reply to `ingest_text` is lost, the calling model sends the same text
again. The server recognizes the repeat by comparing text; no key is asked of
the client. The comparison is exact, scoped to one campaign, ignores the
title, and has no time limit. A repeated chunk of a split document is
compared with the last chunk received, not with the end of the accumulated
text, so a short genuine chunk is never dropped for matching the ending.

Mockup: none

Runner: claude-code

Model: sonnet

Scope:

  - **Bookkeeping in `sources.metadata`** (no migration): `lastChunkLength`,
    the length of the most recently received chunk, and `ingestFinal: true`
    once a final chunk has been accepted. A source without `ingestFinal`
    counts as final if its status is anything but `pending`.
  - **New text, no `sourceId`, existing campaign.** Before creating a source,
    look for one in the campaign whose stored text (`metadata.content`, or
    `metadata.extractedText` when there is no `content`) equals `content`
    exactly and whose status is not `error`. If several match, use the oldest.
    - `final: true` matches any such source.
    - `final: false` matches only a source that is not yet final, so starting
      a new split document never attaches to a finished one.
  - **Chunk with a `sourceId`.** If `content` equals the last chunk received
    for that source, do not append it, whatever the source's status. Otherwise
    append as today, including today's `ValidationError` when the source is no
    longer `pending`; also refuse a new chunk once `ingestFinal` is set.
  - **Processing starts exactly once.** A call with `final: true` starts
    `processSource` only if it is the call that sets `ingestFinal`. A repeated
    final chunk returns the source without restarting it; a repeated chunk
    that is now marked final does start it.
  - **Concurrent repeats are safe.** Do the lookup and create in one
    transaction holding an advisory lock derived from the campaign and text,
    and the append check and write in one transaction holding the source row
    lock. Do not add a unique index: the web upload flow lets a user keep both
    copies deliberately.
  - **Response** gains `alreadyIngested: boolean`: true when the call matched
    existing text and wrote none. `source` then holds the existing source's id
    and current status. Entity-candidate and contradiction detection still
    run, since the original confirm token was lost with the reply.
  - **Description**: on a lost reply or error, retry with exactly the same
    text and the same `sourceId`; if `alreadyIngested` is true, tell the user
    the text was already there. After a lost reply to a call that used
    `newCampaign`, check `list_campaigns` before retrying.

Out of scope: A client-supplied idempotency key. Fuzzy or near-duplicate
  matching. Recognizing a whole split document sent again from its first
  chunk after it finished. Preventing a duplicate campaign from a retried
  `newCampaign` call beyond the description text. Any override to force a
  duplicate — delete the source first (`T-203`). Web upload and paste
  behavior. Cleaning up duplicates that already exist.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - the same text sent twice yields one source, one set of chunks,
    `alreadyIngested: true` and the original id, including when the title
    differs; the same text in another campaign creates a new source
  - a match in `error` status is ignored and a new source is created
  - in a split document, a repeated middle chunk is stored once; a repeated
    final chunk returns success and processing runs once (asserted by chunk
    count), both while the source is `pending` and after it is `done`
  - a genuine short chunk equal to the last few characters of the previous
    chunk is appended
  - two identical calls issued concurrently create one source
  - a first chunk with `final: false` that equals a finished source's text
    creates a new source
  - a repeated call still returns `entityCandidates` with a usable token

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
