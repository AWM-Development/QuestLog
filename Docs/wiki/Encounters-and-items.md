# Encounters and items

## Saved encounters

A saved encounter is a name, optional notes and a roster of entity and count pairs (`G-038`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-038-encounter-generation-and-save.md); `T-173`). Two goblins are one row with a count of 2, not two entities.

Member rows carry no campaign id. The campaign is enforced through the parent encounter and by checking that every member belongs to it, so code that reads members must join through `encounters`. The foreign keys don't cascade: the service removes member rows itself. Entities are only archived, never deleted (`G-006`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-006-entity-delete-archive-semantics.md)), so a roster can't lose its target. A roster holds at most 100 entries of at most 1,000 each, guardrails that can be raised.

Editing and deleting are previewed and confirmed (`T-191`). An edit that gives a roster replaces the whole roster.

## Generating an encounter

`generate_encounter` reads a description with the [structured model call](Lore-and-corrections) and matches each creature against the campaign's active monsters (`T-174`). The match ignores case, spacing and simple plurals, and is deliberately not fuzzy: a trigram match folded "hobgoblin" into "Goblin". A missed match shows in the preview as a new monster, where the DM can see it. When two monsters share a name, the first is taken.

`confirm_generate_encounter` applies the whole preview or nothing, creating the new monsters with a name only. It doesn't match again, so a monster created in between gives a duplicate, which is accepted for one user.

Balancing by challenge rating and party size is an open question, `G-049` ([issue](https://github.com/AWM-Development/QuestLog/issues/661)), and is not built.

## Live combat

There is no stored fight (`G-037`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-037-live-encounter-mode.md)). The conversation keeps track, as a DM does. The `encounter` tool only does arithmetic worth getting right, and uses no database: `roll_initiative` sorts values already rolled, keeping input order for ties, and `apply_hp_delta` clamps hit points and returns `healthy`, `bloodied` (half or less) or `down`.

## Stat blocks and templates

An entity has 19 nullable stat block fields of its own, from armor class to languages (`G-036`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-036-stat-block-template-system.md); `T-175`). Fixed values have columns, lists and maps are JSON. Nothing limits them to monsters. `get_entity` and `list_entities` return them for every entity. A new field goes in the shared field list, the table, the two tool descriptions and `buildRenderContext` in `stat-block-render.service.ts`, which picks fields one by one: a template can't show a field missing there. An npc can be paired both ways with its monster entity through `linkedEntityId`.

Templates are HTML and CSS with placeholders, shared by all campaigns, and each campaign picks one (`T-176`). Because they are global, a test deletes the ones it creates. `list_stat_block_templates` leaves the body out to save the model's context.

`get_entity` adds the block as markdown text when the entity is a monster with armor class and hit points and the campaign has a template (`T-177`):

- A template that fails to compile or run returns a message naming it, and the lookup still succeeds.
- DM notes are never passed to a template, since the text may be read to players.
- `log` is turned off, because standard output carries the stdio protocol.
- Source line breaks in a template collapse as in HTML. A plain text value keeps its own.

## Cards

`G-039` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-039-stat-block-image-rendering.md)) had chosen drawn images. `G-764` ([issue](https://github.com/AWM-Development/QuestLog/issues/764)) replaced that: stat blocks and items are to be live HTML cards shown through MCP Apps, made on request with no stored files, with text beside every card. Only the [test card](MCP-tools) is built. The stat block card is `T-178` and the item card `T-187`.

## Inventory and wealth

`add_item`, `transfer_item` and `adjust_wealth` write at once, with no preview and no write record, and `list_inventory` only reads (`G-023`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-023-inventory-management-design.md); `T-143`). Any entity can own an item, and an item with no owner is in the party pool. Owners and items are looked up within the campaign. Wealth is one amount per denomination and can't go below zero.

Item templates are one library for all campaigns (`G-042`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-042-item-template-system.md); `T-185`). Adding an item from a template copies its values once, so later changes to the template don't reach the item (`T-186`). The name is optional in the published schema and required by the service when there is no template, because a schema rule would hide every argument. Numbers are capped at what the column holds.
