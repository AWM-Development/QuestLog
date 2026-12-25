# T-175 — monster stat-block columns on entities

Milestone ref: M-STATBLOCK (`Docs/milestones/MILESTONES_V1_8_MCP.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P1

Branch: feat/m-statblock/t-175-monster-stat-block-columns

Context files (load ONLY these):
  - packages/core/src/db/schema/tables.ts (`entities` table — extend it with the new nullable stat-block columns, same table `linkedEntityId` (T-171) was already added to)
  - packages/core/src/db/schema/schema.test.ts (structural schema test)
  - packages/core/src/services/entity.service.ts (`create`, `update` — extend both to accept the new fields; `T-171`'s `linkedEntityId` handling is the most recent precedent for extending these two methods)
  - packages/shared/src/validators/entity.ts (`EntityCreateInput`, `EntityUpdateInput` — add the new optional fields)
  - packages/mcp/src/tools/create-entity.ts, packages/mcp/src/tools/update-entity.ts, packages/mcp/src/tools/confirm-update-entity.ts (wiring, same shape `T-171` already used for `linkedEntityId`)
  - packages/mcp/src/content/tool-descriptions.ts (update `CREATE_ENTITY_DESCRIPTION`/`UPDATE_ENTITY_DESCRIPTION`)

## Relevant background

excerpted from `Docs/tickets/gated/resolved/G-036-stat-block-template-system.md` § Resolution, as of 2026-08-22

Hybrid schema: discrete typed columns for fixed/always-present fields (AC,
HP, speed, six ability scores, CR/XP — always present, fixed shape,
queryable/indexable for `G-049`'s eventual CR-range filtering), JSONB only
for genuinely irregular list-shaped data (traits, actions — variable-length
`{name, description}` pairs). Creation flow: deferred — `create_entity` for
type `monster` works exactly like any other type, stat-block fields filled
in later via `update_entity`. **Table placement is this ticket's own call,
not pre-decided by `G-036`**: the new columns land on `entities` itself
(nullable, populated only when `type === "monster"`), the same shared-table
pattern `dmNotes`/`attributes`/`T-171`'s `linkedEntityId` already use,
rather than a separate `monster_stats` table — flag this in review if it
turns out `entities` growing this much wider is a problem in practice.

Mockup: none

Runner: claude-code

Model: sonnet

Scope:

  - **New nullable columns on `entities`** (all populated only for `type
    === "monster"`, left `null` for every other type):
    - `armorClass` (integer)
    - `hitPoints` (integer) — the stat block's baseline/max HP, distinct
      from `T-172`'s live per-combatant current/max HP tracked separately
      during an actual encounter
    - `speed` (jsonb, `Record<string, number>` — e.g. `{ walk: 30, fly: 60
      }` — multiple movement types don't fit one scalar)
    - `strength`, `dexterity`, `constitution`, `intelligence`, `wisdom`,
      `charisma` (integer × 6 — the six ability scores, always present as
      a fixed set)
    - `challengeRating` (Postgres `numeric` — e.g. `0.25` for CR 1/4,
      `0.125` for CR 1/8 — stored as a comparable number, not the display
      string, so a future CR-range filter (`G-049`) is a plain numeric
      comparison; format to the traditional "1/4" display string in the
      rendering layer, not here)
    - `xp` (integer)
    - `traits` (jsonb, `{ name: string, description: string }[]`)
    - `actions` (jsonb, `{ name: string, description: string }[]`)
    - `saves` (jsonb, sparse `Record<string, number>` keyed by ability
      abbreviation — not every monster lists all six)
    - `skills` (jsonb, sparse `Record<string, number>` keyed by skill name)
    - `resistances`, `immunities`, `senses`, `languages` (jsonb,
      `string[]` each — flat lists, matching how a 5e stat block lists
      these as plain comma-separated lines)
    - New Drizzle migration.
  - **`entityService.create`/`update`**: accept all the above as optional
    input fields, same partial-update shape `T-171`'s `linkedEntityId`
    already established for `update`. No validation that these are only
    ever set when `type === "monster"` — same "generic column, meaningful
    for one type" precedent `dmNotes` already sets; don't add a type-gate
    check that doesn't exist for any other shared field.
  - **`EntityCreateInput`/`EntityUpdateInput`**: add every field above as
    optional (Zod), matching the column types (`speed`/`traits`/`actions`/
    `saves`/`skills`/`resistances`/`immunities`/`senses`/`languages` each
    get their own nested Zod shape, not a bare `z.record(z.unknown())` —
    validate the actual structure, e.g. `traits`/`actions` as
    `z.array(z.object({ name: z.string(), description: z.string() }))`).

Out of scope: `stat_block_templates`, template CRUD, or any rendering
  (markdown or image) — `T-176`/`T-177`/`T-178`. Any UI for entering these
  fields — MCP tool input only. Validating `challengeRating` against a
  real fractional-CR enum (1/8, 1/4, 1/2, 1, 2, ...) — accept any
  non-negative `numeric` value, no enum restriction (a homebrew ruleset per
  `G-036`'s ruleset-agnostic framing may not use 5e's exact CR scale at
  all).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `campaign-scoping.test.ts`'s guard still passes unmodified
  - a test: `create_entity` with `type: "monster"` and a full set of
    stat-block fields persists all of them correctly, retrievable via
    `getById`; `create_entity` with `type: "npc"` (no stat-block fields
    provided) leaves every new column `null`
  - a test: `update_entity`/`confirm_update_entity` can set/overwrite a
    monster's stat-block fields on an already-existing entity, same
    partial-update semantics every other field already has

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_8_MCP.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.

## Plan

**Goal:** Alex can store a monster's full stat block on its entity, at creation or later.

**Steps:**
  1. Failing tests first: validator, service create/update, and the two MCP tools — `packages/core/src/services/entity.service.test.ts`, `packages/mcp/src/tools/create-entity.test.ts`, `packages/mcp/src/tools/update-entity.test.ts`
  2. Add the 19 nullable columns from Scope to `entities`, no defaults. `challengeRating` is `numeric("challenge_rating", { mode: "number" })` so it reads back as a number. JSONB columns get a `$type`. — `packages/core/src/db/schema/tables.ts`
  3. Generate the migration with `pnpm --filter @questlog/server db:generate`; it must hold only `ADD COLUMN`. Then migrate this lane's databases. — `packages/core/src/db/migrations/`
  4. Define the fields once as a plain object of optional Zod shapes, `statBlockFields`, plus `StatBlockInput = z.object(statBlockFields)` and its type. Spread `statBlockFields` into `EntityCreateInput` and `EntityUpdateInput`, and make update's "at least one field" check count them. Integers are `.int().min(0)`, except save and skill bonuses, which may be negative; `challengeRating` is `.min(0)` with no enum. Cap names at 200 characters, descriptions at 2000 and lists at 50. — `packages/shared/src/validators/entity.ts`, `packages/shared/src/validators/index.ts`
  5. `create`, `createSeeded` and `update` accept `Partial` of that type and pass it through. `create` has two insert branches (with and without a link): both need it. `update` copies only the keys present, as it does now. No check on `type`. — `packages/core/src/services/entity.service.ts`
  6. Wire the tools with a rest parameter for the stat-block fields instead of naming 19 of them. The update preview's `before`/`after` keep today's five keys and add only the stat-block fields being changed. — `packages/mcp/src/tools/create-entity.ts`, `packages/mcp/src/tools/update-entity.ts`, `packages/mcp/src/tools/confirm-update-entity.ts`
  7. Mention the stat-block fields in the two descriptions, then run `pnpm --filter @questlog/mcp contract:update`; the snapshot diff must be additive. — `packages/mcp/src/content/tool-descriptions.ts`, `packages/mcp/src/contract/tools.snapshot.json`
  8. Write the implementation note (CI requires one): why the columns sit on `entities`, and that `get_entity` and `list_entities` now return them. — `Docs/implementation-notes.d/T-175.md`

**Reuse map:**
  - columns and migration → `packages/core/src/db/migrations/0021_cuddly_lucky_pierre.sql` and `linkedEntityId` in `packages/core/src/db/schema/tables.ts`
  - service input type → the shared type imported as `packages/core/src/services/campaign.service.ts` does with `CampaignCreateInput`
  - input caps → `packages/shared/src/validators/encounter.ts`
  - tool wiring and preview → `linkedEntityId` in `packages/mcp/src/tools/update-entity.ts`
  - tests → `packages/mcp/src/tools/update-entity.test.ts`, "previews dmNotes in both before and after"

**New abstractions allowed:** `statBlockFields`, `StatBlockInput` and its type, one shared `{ name, description }` shape for traits and actions; if the tools need it, one exported list of the field names derived from `statBlockFields`

**Files in scope:**
  - packages/core/src/db/schema/tables.ts
  - packages/core/src/db/schema/schema.test.ts
  - packages/core/src/db/migrations/0022_*.sql
  - packages/core/src/db/migrations/meta/0022_snapshot.json
  - packages/core/src/db/migrations/meta/_journal.json
  - packages/core/src/services/entity.service.ts
  - packages/core/src/services/entity.service.test.ts
  - packages/shared/src/validators/entity.ts
  - packages/shared/src/validators/entity.test.ts
  - packages/shared/src/validators/index.ts
  - packages/mcp/src/tools/create-entity.ts
  - packages/mcp/src/tools/create-entity.test.ts
  - packages/mcp/src/tools/update-entity.ts
  - packages/mcp/src/tools/update-entity.test.ts
  - packages/mcp/src/tools/confirm-update-entity.ts
  - packages/mcp/src/content/tool-descriptions.ts
  - packages/mcp/src/contract/tools.snapshot.json

**Tests:** Fail before, pass after: a monster created with every field reads back identical through `getById`, `challengeRating` 0.25 as a number; the same when created with `linkedEntityId`; an npc created without them has every new column `null`; previewing then confirming a change to two stat-block fields changes only those two; an update holding only a stat-block field is accepted; a trait without a description is rejected. `campaign-scoping.test.ts` and the contract test pass.

**Risk:** routine — the migration only adds nullable columns and the MCP change only adds optional inputs

**Agent:** Sonnet
