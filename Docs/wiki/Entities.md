# Entities

An entity is a named thing in a campaign, stored as one row. Its type is one of `npc`, `location`, `faction`, `item`, `arc`, `pc`, `monster` or `rule`. `rule` is for campaign mechanics, house rules and effects of an environment (`T-190`). The candidate extraction prompt lists the kinds twice, once in prose: a new type needs that prose edited by hand, and a typed test fails until it is.

A description or DM note given to a tool is at most 2,000 characters. `G-054` (note `g-054`, [issue](https://github.com/AWM-Development/QuestLog/issues/664)) decided on one limit of 4,000 for every type, where longer text can still be made shorter. That is not built yet.

## Seeding from lore

`create_entity` first searches ingested lore for the name, with the type added as a hint (`T-083`, `G-016`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-016-lore-seeded-entity-creation-design.md)). The confidence is the highest raw score of any result, not the first result's, because results are ordered with recency mixed in. At 0.7 or more, every passage that clears the line goes into a drafted description, grouped by source so that sources that disagree stay visible. A description the caller supplied is kept, and the draft is added after it. The passages used are recorded in the entity's `attributes`. Citations come back either way.

## Extraction and candidates

`ingest_text` asks the model for new named things in the text (`T-079`, `T-119`, `G-021`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-021-entity-extraction-algorithm-quality.md)), using the [shared structured call](Lore-and-corrections). Spans that match a known entity are dropped, and a repeated name is proposed once. This runs before the tool answers, and a failure is logged without hiding the new source.

The candidates are staged, not created. `confirm_ingest_entities` creates all or the chosen ones (`T-080`). A candidate marked `unclassified` needs a type override, or it alone is rejected and the rest are created. Each new entity links to its source, both in `sourceId` and as `attributes.extractedFrom` (`T-081`).

The earlier cue-based guesser (`T-078`) is still in the code, used only by tests.

## Name matching

`get_entity` by name reports whether the match is `exact` or `fuzzy`. Exact means equal after ignoring case and extra spaces, never a trigram score of 1, since two different names can share a trigram set. When any exact row exists, only exact rows compete (`T-188`). A fuzzy match is a suggestion.

Text is scanned for known entities in two passes (`T-832`). First, whole-word exact matches: "Ash" matches in "Ash's", not in "flash" or "Ash-grey". These settle first, so a close match never takes their words. Then, only for an entity with no exact match, close ones, ignoring a leading "the", "a" or "an", outer punctuation and a possessive ending; any numbers must be equal. A close match is only a suggestion (`ambiguous`, even with one candidate): it is never linked or written. A lower-case common word equal to a name ("ash" for Ash) still matches.

The close-match threshold, 0.75, was chosen on the labelled sample in `packages/core/src/services/entity.service.test.ts` (9 typos):

| Threshold | Typos offered | Wrong suggestions |
|---|---|---|
| 0.5 | 9 | 8 |
| 0.65, 0.7 | 8 | 3 |
| 0.72 | 7 | 2 |
| 0.75 | 6 | 1 |
| 0.78, 0.8 | 5 | 0 |

Name lookups use a lower threshold of their own. `log_session` does the scan through a detector registry, so other kinds of detector can be added (`G-041`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-041-generalized-freeform-text-detection.md); `T-200`). The entity detector is registered inside the registry module, so importing the registry is enough.

## Parents

An entity can sit inside another through `parentEntityId`, such as a room in a dungeon (`G-053`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-053-composable-sub-entities.md); `T-183`, `T-184`). If the best name matches are under different parents, the lookup returns `AMBIGUOUS_ENTITY` and the model asks the user, because QuestLog stores no current location.

A move is checked for loops at preview and again at confirm, as the tree may have changed (`T-189`). The check locks no rows, so two confirms at the same instant could still make a loop, which is accepted for one user.

## Connections

`G-055` ([issue](https://github.com/AWM-Development/QuestLog/issues/665)) decided how entities connect. It is not built yet:

- One record in `entity_relationships` is one connection, read from both sides, so two rooms can't disagree about a door. Containment stays in `parentEntityId`.
- Between rooms it has a fixed kind and a note (`T-905`). Between anything else it has the DM's own label and, optionally, how it reads from the other side. Without that, the first label shows with its direction, and QuestLog never makes one up (`T-931`).
- In chat, Claude adds and removes connections without asking, because entering a dungeon takes dozens. Each call goes in the history and can be undone (`T-1014`).
- A locked way can link to the entity that opens it (`T-1015`, `T-1018`).
- A read-only check, run when asked, reports layout mistakes in one place, such as a room with no way in. It can't see a missing door in a room that has other exits (`T-1016`).
- A rule that applies in a room, with a level such as "Exposed", is a field on the room and not a connection (`T-1017`, `T-1019`).

## DM notes

`dmNotes` is written only by hand and is never seeded (`G-032`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-032-party-knowledge-epistemic-state.md)). Lore queries tag each entity line `[PARTY]` or `[DM]`, and tool descriptions say never to read DM notes to players.

## Finding entities by their text

`query_lore` searches ingested lore and session logs, not entity text. It lists the campaign's entities beside the results, in no particular order and archived ones included, with a summary and DM notes but no description, until that section's space runs out.

`G-056` ([issue](https://github.com/AWM-Development/QuestLog/issues/666)) decided how that changes. It is not built yet:

- Entity text gets a search index of its own, apart from lore. In the lore index, a correction could retire a passage that the entity still says, and new entities could be seeded from other entities' text. The index is only a copy, so it can be rebuilt.
- It is updated just after a save, or after a whole change set, never inside its transaction. A failed update doesn't fail the save, and word search reads the entity itself, so it is never behind (`T-988`).
- DM notes are searched too, indexed apart from shareable text and still tagged `[DM]`. Only matching entities are listed, and archived ones are left out (`T-989`).
- An option on `query_lore` includes archived entities, marked as such (`T-990`).

## Borrowing

`borrow_entity` copies an entity into another campaign, once, with no link back (`G-033`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-033-cross-campaign-entity-borrowing.md)). It copies name, type, description and DM notes, with a line saying where it came from. Stat block fields, lore, items and session links are not copied. The old seeding record is replaced by `borrowedFrom`, since it pointed at another campaign's passages. Both campaign ids are given, so each read and write stays scoped.

## The party

`campaigns.partyId` is a shared value with no `parties` table (`T-150`, `G-024`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-024-campaign-source-party-conceptual-model.md)). Campaigns with the same value are one party. Reads stay scoped to one campaign, and sharing lore across them is not built.

A roster of which `pc` joined and left, and when, is kept in `party_memberships` (`T-201`, [G-044](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-044-party-roster-concept.md)). Archiving a member closes their open stint, and the archive preview says so. No MCP tool manages the roster yet.

## History and undo

`G-057` (note `g-057`, [issue](https://github.com/AWM-Development/QuestLog/issues/667)) decided that website and chat changes share one history, and that undo refuses when anything it would change is newer. That is not built yet.
