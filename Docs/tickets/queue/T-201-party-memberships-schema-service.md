# T-201 — party_memberships schema, backfill and service

Milestone ref: M-ROSTER (`Docs/milestones/MILESTONES_V1_7_MCP.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P2

Branch: feat/m-roster/t-201-party-memberships-schema-service

Context files (load ONLY these):
  - packages/core/src/db/schema/tables.ts (`inventoryItems` — closest precedent for a campaign-scoped table referencing `entities`; `sessions` for `sessionNumber`/`date`)
  - packages/core/src/db/schema/inventory.test.ts, packages/core/src/db/schema/schema.test.ts (schema test precedents)
  - packages/core/src/db/global-setup.ts, packages/core/src/db/test-helpers.ts (`TABLES_IN_DELETE_ORDER`, `deleteCampaignTree` — both must learn the new table)
  - packages/core/src/services/inventory.service.ts (service precedent: scoped lookups, read-then-write in a transaction)
  - packages/core/src/services/entity.service.ts (`getById`, `archive`, `unarchive`)
  - packages/core/src/lib/errors.ts
  - packages/mcp/src/tools/archive-entity.ts, packages/mcp/src/tools/archive-entity.test.ts, packages/mcp/src/tools/confirm-archive-entity.ts
  - .claude/rules/db.md

## Relevant background

excerpted from `Docs/tickets/gated/resolved/G-044-party-roster-concept.md`
§ Resolution, as of 2026-12-24

The party roster is a history of stints. One `party_memberships` row is one
continuous period a `pc` spent in the party; leaving closes the row and
rejoining opens a new one. The current party is every open row. Dates are
calendar days, inclusive at both ends, so a PC who dies in a session still
counts as present for it. `joined_on` is null only for PCs that existed
before this table did: "joined at some unrecorded point", treated as always
having been a member until `left_on`.

Mockup: none

Runner: claude-code

Model: sonnet

Scope:

  - **New table `party_memberships`**: `id` (uuid pk), `campaignId` (FK →
    `campaigns.id`, not null), `entityId` (FK → `entities.id`, not null),
    `joinedOn` (`date`, nullable), `leftOn` (`date`, nullable; null = still
    in the party), `leftReason` (text, nullable, free text such as "died" or
    "benched"), `createdAt`/`updatedAt`. Index on `campaignId`. Partial
    unique index on `entityId` where `left_on IS NULL` (at most one open
    stint per PC). Check constraint: `left_on >= joined_on` when both are
    set. FKs are `ON DELETE no action`, matching every sibling table.
  - **Journaled migration with backfill**: the same migration inserts one
    open row (`joined_on` null) for every existing entity with `type = 'pc'`
    and `status = 'active'`. Archived PCs are not backfilled, because their
    leave date is unknown.
  - **Test cleanup**: add the table to `TABLES_IN_DELETE_ORDER` and
    `deleteCampaignTree`, before `entities`.
  - **New service**, `packages/core/src/services/party.service.ts`. Every
    method takes `campaignId` and scopes by it. "Today" means the current
    UTC calendar day.
    - `join(db, { campaignId, entityId, joinedOn? })` — `joinedOn` defaults
      to today. `NotFoundError` if the entity is not in the campaign;
      `ValidationError` if it is not a `pc`, is archived, already has an open
      stint, or `joinedOn` falls before the latest `leftOn` of an earlier
      stint. The same day is allowed.
    - `leave(db, { campaignId, entityId, leftOn?, leftReason? })` — closes
      the open stint; `leftOn` defaults to today. `ValidationError` if there
      is no open stint or `leftOn` is before `joinedOn`. Must accept a
      `Transaction`, since `T-202` calls it from a confirm handler.
    - `list(db, { campaignId, asOf? })` — `asOf` is one of `{ date }` or
      `{ sessionNumber }`. Without it, returns open stints. With it, returns
      stints where `(joinedOn is null or joinedOn <= day) and (leftOn is null
      or leftOn >= day)`, one entry per entity (the latest stint wins when
      two touch the same day). `sessionNumber` resolves to that session's
      `date` as a UTC calendar day: `NotFoundError` if no session has that
      number; if several do (numbers are not unique in the schema), use the
      one with the latest `date`. Each entry is `{ entityId, name, joinedOn,
      leftOn, leftReason }`. Archived entities are included, so a dead PC
      still appears in the past.
    - `history(db, { campaignId, entityId })` — every stint for one PC,
      oldest first, null `joinedOn` first.
  - **Archiving closes the stint**: `entityService.archive` also closes the
    entity's open stint, if any, with `leftOn` = today and `leftReason`
    "archived", atomically with the status change. If the open stint's
    `joinedOn` is in the future, use `joinedOn` as `leftOn` so the check
    constraint holds. `archive_entity`'s preview payload gains
    `closesPartyMembership: boolean`. Unarchiving does not reopen or create
    a stint.

Out of scope: Any new MCP tool — `T-202`. Automatically adding a newly
  created `pc` to the party — joining is always explicit. Editing or deleting
  a past stint. Changing `update_entity`: a `pc` whose type later changes
  keeps its rows. Copying memberships in `borrow_entity`. Any change to
  `campaign_wealth` or `inventory_items`. Party level or encounter balancing
  — `G-049`. The parent-of-campaigns `partyId` — `T-150`, an unrelated use of
  the word "party".

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - a schema test proves a second open stint for one entity and a `left_on`
    earlier than `joined_on` are both rejected by the database
  - a migration test (or pasted proof in the ticket report) shows an existing
    active `pc` gets one open row with null `joined_on`, while an archived
    `pc` and an active `npc` get none
  - `party.service.test.ts`: join → leave → rejoin yields two stints in
    `history` and one entry in the current `list`; `list` as of a session on
    the PC's `leftOn` day includes them, and as of a session the next day
    does not; a backfilled null-`joinedOn` PC appears for any past date;
    joining twice, joining an `npc`, joining an archived `pc`, and leaving
    with no open stint each throw `ValidationError`; an entity from another
    campaign throws `NotFoundError`; an unknown `sessionNumber` throws
    `NotFoundError`
  - archiving a PC with an open stint closes it with reason "archived";
    unarchiving leaves it closed; archiving an entity with no stint behaves
    exactly as before

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_7_MCP.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
