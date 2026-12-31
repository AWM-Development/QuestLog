# QuestLog — v1.9 Milestones (Structured-Content Authoring & Detection Generalization)

**Open work:** [the v1.9 milestone on GitHub](https://github.com/AWM-Development/QuestLog/milestone/11). The items below without a checkbox are open there; this file keeps the reasoning (G-059).

**Location:** `Docs/milestones/MILESTONES_V1_9_MCP.md`
**Status:** Placeholder — `M-DETECT` (`T-200`) and `M-ITEMTEMPLATE` (`T-185`, `T-186`, `T-187`) have task lists; `M-ENTITYSEARCH`, `M-CHANGESET` and `M-ENTITYGRAPH` have tickets. Not yet a task source `CLAUDE.md` points to; gets added there once at least one milestone below has real tasks (mirrors `MILESTONES_V1_5/6/7/8_MCP.md`'s own Status line). Takes the next free version slot after `v1.8` (encounter tracking, unrelated scope).
**Created:** 2026-08-07, reserved during `G-023`'s `/ungate` resolution — two pieces of future scope Alex raised in that same conversation both needed a home, per the same "bundle unrelated future gates under one version slot" convention `v1.5` and `v1.7` already use.

## Why v1.9 exists

Two independent pieces of scope, both surfaced while resolving `G-023` (inventory management, v1.5):

1. **Generalized freeform-text detection** (`G-041`) — `log_session`'s entity-mention scan is today's only automatic detection-from-text mechanism; `G-023` deliberately deferred auto-detecting loot/wealth mentions rather than bolting a bespoke detector onto inventory. This gate asks whether detection should generalize into one reusable mechanism across entities, inventory, and future consumers, once there's more than one concrete use case to design against.
2. **Item template system** (`G-042`) — Alex wants the ability to author/upload structured item templates, the same shape of problem `G-036` (stat block templates, v1.8) solves for monsters: a structured, reusable definition format that individual records (there, `monster` entities; here, `inventory_items` rows) get created from or rendered through, rather than every item being freeform text. See `G-042` for the full open question and its explicit cross-reference to `G-036`'s precedent.

These two are otherwise unconnected — bundled into one version number only because both needed a home and neither is large enough (or urgent enough) to justify its own version bump on its own.

**Added 2026-10-01: structured entity content.** Three more gated milestones, all from the Ash Keep field report (`Docs/archive/FIELD_REPORT_ASH_KEEP_2026-10.md`): a ~70k-char dungeon stored as one `location` entity that couldn't be edited, searched or checked for structural consistency. They build on `G-053`'s parent/child hierarchy (`T-183`/`T-184`, M-BUG.8) and fit this version's "structured-content authoring" theme:

3. **Typed entity relationships** (`G-055`): room connections with properties (via, locked_by, one-way, hidden + DC) and a structural-validation check, using the existing but unused `entity_relationships` table. This brings the MCP half of v2 §5.2 forward. v2's web UI and visual map stay deferred.
4. **Entity content in search** (`G-056`): `query_lore` searches only ingested chunks, so entity descriptions (and soon, every child room) can't be found by meaning.
5. **Multi-entity change sets and version history** (`G-057`): stage, preview and atomically apply edits across many entities, with per-entity revision history.

**Anticipated but not yet gated:** Alex has also flagged **loot-table generation** (assembling a table of possible loot, weighted/random-drawing individual items, some of which may come from `G-042`'s templates) as a future capability that likely lands in this same milestone once `G-042` (and possibly `G-041`) resolve enough to make it concretely scopable. Not filed as its own gate yet — deliberately, per `GATE_SPEC.md`'s "don't invent a decision" discipline — because its shape depends on `G-042`'s resolution (a loot table drawing from item templates needs the templates to exist first) and no open question has been articulated yet beyond "we'll want this eventually." Revisit once `G-042` resolves.

**Resolved gates going into this milestone:**
- [G-055](https://github.com/AWM-Development/QuestLog/issues/665) — resolved 2026-12-31 via `/ungate`, together with Alex. Connections in chat without asking first, locks that link to what opens them, a layout check, and a field for a room's rule.
- [G-056](https://github.com/AWM-Development/QuestLog/issues/666) — resolved 2026-12-30 via `/ungate`, together with Alex. Entity text gets a search index of its own, private notes included and tagged, and `query_lore` shows only matching entities.
- [G-057](https://github.com/AWM-Development/QuestLog/issues/667) — resolved 2026-12-29 via `/ungate`, together with Alex. One history for website and chat changes, undo that never overwrites newer work, phrase edits, and change sets.
- `G-041` (`Docs/tickets/gated/resolved/G-041-generalized-freeform-text-detection.md`) — resolved 2026-08-25 via `/ungate`, together with Alex. Pluggable detector registry built now, with only `log_session` moved onto it; ticketed `T-200`.
- `G-042` (`Docs/tickets/gated/resolved/G-042-item-template-system.md`) — resolved 2026-09-04 via `/ungate`, together with Alex. Global shared `item_templates` library (not per-campaign/per-ruleset), hybrid discrete/JSONB field shape (mirroring `G-036`'s monster-schema split), snapshot instantiation into `inventory_items` (not a live reference), and an image-rendering ambition — but with one fixed, QuestLog-built card layout rather than a DM-authorable template library, reusing `T-178`'s Satori/`StorageProvider` pipeline rather than integrating a second time. `M-ITEMTEMPLATE` drafted three tickets (`T-185`, `T-186`, `T-187`). See the resolved gate-stub for full rationale.

---

## Milestone M-DETECT — Generalized freeform-text detection

**Goal:** one reusable "detect mentions of X in freeform text" mechanism,
proven against the one detector that already exists (`log_session`'s
entity-mention scan), before a second concrete consumer (e.g. inventory
auto-detect) is designed against it. See `G-041`'s Resolution for the full
decision.

### Tasks

- [x] **M-DETECT.1 — Pluggable detector registry + retrofit `log_session`** (T-200)
  A small `register(type, detector)` / `detect(db, type, args)` registry
  in `packages/core`, the existing entity-mention detection registered
  under `"entity"`, and `log_session`'s tool handler retrofitted to call
  through the registry instead of `entityService.detectSpans` directly.
  No second detector built yet — `continuity.service.ts`'s own direct
  `detectSpans` call stays as-is.

## Milestone M-ITEMTEMPLATE — Item template system

**Goal:** A global library of reusable, structured item definitions
(`item_templates`) that `add_item` can instantiate from (snapshot copy),
each rendered through one fixed built-in card layout into a cached PNG
image — the same image ambition `G-036`/`G-039` set for monster stat
blocks, without standing up a second DM-authorable template-layout system.
Resolved via `G-042` (2026-09-04) — see "Resolved gates" above for the
full design decisions this task list builds from.

**Context:** No PRD section covers this — new feature idea raised while
resolving `G-023` (v1.5, inventory management), gated as `G-042` and
resolved 2026-09-04. Builds on `inventory_items` (`G-023`/`T-142`) and
reuses `T-178`'s Satori-rendering/`StorageProvider`-caching pipeline
(`G-036`/`G-039`, v1.8) rather than duplicating either.

### Tasks

- **M-ITEMTEMPLATE.1 — `item_templates` table + template CRUD (create/list)** ([T-185](https://github.com/AWM-Development/QuestLog/issues/590))
  Global, non-campaign-scoped library table (discrete columns for
  category/rarity/baseValue/weight, JSONB for irregular properties) plus
  `create_item_template`/`list_item_templates` quick-action tools. See
  `T-185` for full scope.

- **M-ITEMTEMPLATE.2 — `add_item` template instantiation (snapshot)** ([T-186](https://github.com/AWM-Development/QuestLog/issues/591), Blocked on [T-185](https://github.com/AWM-Development/QuestLog/issues/590))
  `AddItemInput` gains an optional `templateId`; `addItem` snapshots the
  template's fields into the new `inventory_items` row (explicit
  caller-supplied fields still win), with `metadata` carrying `templateId`
  as write-once provenance only. See `T-186` for full scope.

- **M-ITEMTEMPLATE.3 — item template image rendering: fixed card layout + Satori + StorageProvider cache** ([T-187](https://github.com/AWM-Development/QuestLog/issues/592), Blocked on [T-185](https://github.com/AWM-Development/QuestLog/issues/590), [T-178](https://github.com/AWM-Development/QuestLog/issues/583))
  One fixed, code-authored HTML/CSS card layout (not DM-editable),
  rendered per-template (not per-instance) via the same Satori/rasterize
  pipeline and `StorageProvider` cache `T-178` introduces for stat blocks;
  surfaced as an MCP `image` content block alongside `list_item_templates`'
  existing text fields. See `T-187` for full scope.

### Ordering constraint

`T-185` first (both `T-186` and `T-187` need its schema/service). `T-186`
and `T-187` are independent of each other once `T-185` lands, but `T-187`
additionally needs `T-178` (stat block image rendering, v1.8) merged first
— it reuses that ticket's Satori/rasterize dependency and render-service
pattern rather than integrating a second time.

**Anticipated but not yet gated:** loot-table generation (assembling a
weighted/random-draw table of possible loot, some entries drawn from
`item_templates`) is still not filed as its own gate — its shape isn't
concretely scopable yet; revisit once `T-185`/`T-186` actually ship and
there's a real item catalog to draw a loot table from.

## Milestone M-ENTITYGRAPH — Typed entity relationships

**Goal:** Claude can enter and read how things connect, and check a dungeon's layout. Decision and reasoning: [G-055](https://github.com/AWM-Development/QuestLog/issues/665).

### Tasks

The connections themselves are built by website tickets [T-905](https://github.com/AWM-Development/QuestLog/issues/905) and [T-931](https://github.com/AWM-Development/QuestLog/issues/931). These build on them.

- **M-ENTITYGRAPH.1 — Add and remove connections in chat** ([T-1014](https://github.com/AWM-Development/QuestLog/issues/1014), Blocked on T-905, T-931 and T-895)
- **M-ENTITYGRAPH.2 — A locked way links to what opens it** ([T-1015](https://github.com/AWM-Development/QuestLog/issues/1015), Blocked on T-1014)
- **M-ENTITYGRAPH.3 — Check a dungeon's layout for mistakes** ([T-1016](https://github.com/AWM-Development/QuestLog/issues/1016), Blocked on T-1014)
- **M-ENTITYGRAPH.4 — A room can point to the rule that applies in it** ([T-1017](https://github.com/AWM-Development/QuestLog/issues/1017), Blocked on T-894)
- **M-ENTITYGRAPH.5 — Show what opens a locked way on the website** ([T-1018](https://github.com/AWM-Development/QuestLog/issues/1018), Blocked on T-905 and T-1015)
- **M-ENTITYGRAPH.6 — Show and edit a room's rules on the website** ([T-1019](https://github.com/AWM-Development/QuestLog/issues/1019), Blocked on T-888, T-904 and T-1017)

## Milestone M-ENTITYSEARCH — Entity content in `query_lore` search

**Goal:** a question about something written on an entity, such as one room of a dungeon, finds it. Decision and reasoning: [G-056](https://github.com/AWM-Development/QuestLog/issues/666).

### Tasks

- **M-ENTITYSEARCH.1 — Keep a search index of entity text** ([T-988](https://github.com/AWM-Development/QuestLog/issues/988))
- **M-ENTITYSEARCH.2 — `query_lore` finds what is written on entities** ([T-989](https://github.com/AWM-Development/QuestLog/issues/989), Blocked on T-988)
- **M-ENTITYSEARCH.3 — `query_lore` can include archived entities** ([T-990](https://github.com/AWM-Development/QuestLog/issues/990), Blocked on T-989)

## Milestone M-CHANGESET — Multi-entity change sets and entity version history

**Goal:** find, undo and review changes to the campaign, from one edit to a set across many entities. Decision and reasoning: [G-057](https://github.com/AWM-Development/QuestLog/issues/667).

### Tasks

The shared change log and its undo are built by website ticket [T-887](https://github.com/AWM-Development/QuestLog/issues/887). These build on it.

- **M-CHANGESET.1 — Changes made in chat go in the history** ([T-894](https://github.com/AWM-Development/QuestLog/issues/894), Blocked on T-887)
- **M-CHANGESET.2 — See what changed, and undo it, in chat** ([T-895](https://github.com/AWM-Development/QuestLog/issues/895), Blocked on T-894)
- **M-CHANGESET.3 — Change one phrase without rewriting the whole text** ([T-896](https://github.com/AWM-Development/QuestLog/issues/896), Blocked on T-894)
- **M-CHANGESET.4 — Draft many changes as one set** ([T-897](https://github.com/AWM-Development/QuestLog/issues/897), Blocked on T-896)
- **M-CHANGESET.5 — Approve a whole set of changes at once** ([T-898](https://github.com/AWM-Development/QuestLog/issues/898), Blocked on T-897, T-895)
