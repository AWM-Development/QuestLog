export const QUERY_LORE_DESCRIPTION =
	"Query campaign lore via hybrid vector + keyword search. " +
	"Optionally pass a sourceId from list_sources to limit the lore passages to that source; the Campaign Entities section still covers the whole campaign. " +
	'The Campaign Entities section in the assembled text tags each line "[PARTY] ..." (party-safe, safe to read aloud or paraphrase) or "[DM] ..." (that entity\'s DM-only dmNotes — never read aloud or paraphrased to players). ' +
	"Returns assembled context with source citations and a confidence score.";

export const PREP_BRIEF_DESCRIPTION =
	"Assemble a session prep brief for a campaign. " +
	"Each likely NPC includes a dmNotes field (null if none set) — for the DM's own prep reading only, never to be read aloud or paraphrased to players. " +
	"Returns a recap of recent sessions, active plot threads, likely NPCs, quick links, current campaign wealth, and a short list of notable unassigned/party-pool items.";

export const LIST_CAMPAIGNS_DESCRIPTION =
	"List all campaigns. Call this first when the user hasn't supplied a campaignId, so you can identify theirs and use its id in subsequent tool calls. Returns each campaign's id, name, description, theme, gameSystem, and status.";

export const CREATE_CAMPAIGN_DESCRIPTION =
	"Create a new campaign. Direct write — only ever inserts a new row, no preview/confirm needed. Returns the created campaign's id, name, description, theme, gameSystem, and status.";

export const LIST_ENTITIES_DESCRIPTION =
	"List entities in a campaign, optionally filtered by type (npc, location, faction, item, arc, pc, monster, rule). Optionally pass parentEntityId to list only the sub-entities directly inside that entity (e.g. the rooms of a dungeon); a parent's id comes from get_entity or list_entities. Returns the matching entities.";

export const GET_ENTITY_DESCRIPTION =
	"Look up a single entity by id or by fuzzy name match. Exactly one of entityId or name must be provided. " +
	"With name, optionally pass parentEntityId to search only the sub-entities directly inside that entity; it cannot be combined with entityId. " +
	"An AMBIGUOUS_ENTITY error means the name matches entities under different parents, listed in candidates: ask the user which one they mean, then call again with that candidate's entityId, or with name and its parentEntityId. Never pick one yourself. " +
	'A name lookup returns a match object with type ("exact" or "fuzzy"), score, and query. A "fuzzy" match is a suggestion, not proof the named entity exists: confirm with the user before writing to its entityId. To check whether an entity exists before creating it, pass exact: true (only valid with name), which returns NOT_FOUND unless a name matches, ignoring case and extra spaces. ' +
	"dmNotes is DM-only background information — never read aloud or paraphrased to players — while description/summary are party-safe. " +
	"Returns the matching entity, including any inventory items it owns, and — only when it's paired with another entity, such as an npc linked to its monster combat stats — a linkedEntity summary with id, name, and type, plus — only when it has sub-entities — a children list of their id, name, and type.";

export const CREATE_ENTITY_DESCRIPTION =
	"Create a new entity (npc, location, faction, item, arc, pc, monster, or rule — rule is for campaign-specific mechanics, house rules and environmental effects, not creatures or places) in a campaign. Direct write — only ever inserts a new row, no preview/confirm needed. Searches ingested lore for a matching description first: a high-confidence match seeds the description and is cited in the response, a caller-supplied description is never overwritten (a seeded draft is appended alongside it instead), and lower-confidence matches still come back as citations to review. Optionally accepts dmNotes — a manually-authored, DM-only field for the DM's own eyes, never meant to be read aloud to players or otherwise shared with the party; never lore-seeded, unlike description. Optionally accepts linkedEntityId to pair this entity with an existing one in the same campaign (e.g. a monster's combat-stats entity linked to its npc lore/roleplay entity) — the link is set on both entities symmetrically. Optionally accepts parentEntityId to create this entity inside an existing one in the same campaign (e.g. a room in a dungeon); the parent's id comes from get_entity, list_entities, or the create_entity call that made it. For a monster, also optionally accepts its stat block: armorClass, hitPoints, speed (movement type to distance), strength, dexterity, constitution, intelligence, wisdom, charisma, challengeRating (a number, e.g. 0.25 for CR 1/4), xp, traits and actions (lists of {name, description}), saves (bonus by ability abbreviation), skills (bonus by skill name), resistances, immunities, senses, and languages. Returns the created entity along with any lore citations, a confidence score, and whether the description was seeded from ingested lore.";

export const APPEND_ENTITY_NOTE_DESCRIPTION =
	'Append a note to an existing entity\'s description, without overwriting its prior content. Direct write — additive only, no preview/confirm needed. Pass visibility: "dm" to append to the entity\'s DM-only dmNotes field instead — for the DM\'s own eyes, never meant to be read aloud to players or otherwise shared with the party. Omitted or "party" appends to description exactly as before. Returns the updated entity.';

export const UPDATE_ENTITY_DESCRIPTION =
	"Preview a change to an existing entity's name, type, description, dmNotes, linkedEntityId, parentEntityId, or monster stat-block fields: returns the proposed before/after field values without persisting anything. dmNotes is a manually-authored, DM-only field — for the DM's own eyes, never meant to be read aloud to players or otherwise shared with the party. Pass linkedEntityId to pair this entity with another existing one in the same campaign (set symmetrically on both), or linkedEntityId: null to clear an existing link. Pass parentEntityId to move this entity under another one in the same campaign, or parentEntityId: null to make it top-level. Moving or detaching it does not change its children: its own children stay attached to it and are not archived or renamed. The stat-block fields are armorClass, hitPoints, speed (movement type to distance), strength, dexterity, constitution, intelligence, wisdom, charisma, challengeRating (a number, e.g. 0.25 for CR 1/4), xp, traits and actions (lists of {name, description}), saves (bonus by ability abbreviation), skills (bonus by skill name), resistances, immunities, senses, and languages; each one provided replaces the stored value whole, including lists and maps. Summarize the proposed change to the user in plain language before calling confirm_update_entity with the returned token to save it.";

export const CONFIRM_UPDATE_ENTITY_DESCRIPTION =
	"Confirm a previously-previewed update_entity change-set: applies the proposed field changes to the entity. Returns the updated entity.";

export const ARCHIVE_ENTITY_DESCRIPTION =
	"Preview archiving an existing entity: hides it from default listings and lookups without deleting it or marking it narratively dead. Returns the proposed status change without persisting anything. Call confirm_archive_entity with the returned token to save it.";

export const CONFIRM_ARCHIVE_ENTITY_DESCRIPTION =
	"Confirm a previously-previewed archive_entity change: sets the entity's status to archived. Returns the archived entity.";

export const UNARCHIVE_ENTITY_DESCRIPTION =
	"Preview restoring a previously archived entity to active status. Returns the proposed status change without persisting anything. Call confirm_unarchive_entity with the returned token to save it.";

export const CONFIRM_UNARCHIVE_ENTITY_DESCRIPTION =
	"Confirm a previously-previewed unarchive_entity change: sets the entity's status back to active. Returns the reactivated entity.";

export const LOG_SESSION_DESCRIPTION =
	"Preview a new session log: detects entity mentions in the content and returns the session record plus entity links that would be written, without persisting anything. Summarize the proposed session record and entity links to the user in plain language before calling confirm_log_session with the returned token to save it.";

export const CONFIRM_LOG_SESSION_DESCRIPTION =
	"Confirm a previously-previewed log_session change-set: creates the session record, links its confirmed entities, chunks + embeds the content, and applies entity consolidation updates, all inside a single transaction. Returns the created session record, the linked entity ids, and counts of chunks created and entities updated.";

export const INGEST_TEXT_DESCRIPTION =
	"Create a new knowledge-base source from text or markdown and start processing it (chunking + embedding) in the background. " +
	"Provide exactly one of campaignId (from list_campaigns, to attach to an existing campaign) or newCampaign (same shape as create_campaign's input, to spin up a new campaign in the same call) - if newCampaign is used, the response includes the created campaign's id alongside the source's. " +
	"If the user attaches a document (PDF/DOCX/image) to the conversation, extract its text yourself and call this tool directly - do not ask the user to paste it manually. " +
	"If writing out the extracted text yourself would take more than roughly a page or two of your own response, don't put it all in one call: split it across multiple calls instead, passing the first call's returned source.id as sourceId on each subsequent call and final: false until the last chunk (final: true, the default, on the last one) so processing only starts once. " +
	"After the final chunk, proactively call get_source_status to check progress and narrate it to the user. " +
	"Review entityCandidates.candidates with the user and, if they want them created, call confirm_ingest_entities with entityCandidates.token. " +
	"Returns immediately with the source's id, pending status, the created campaign's id if newCampaign was used, and entityCandidates: a staged proposal of new NPCs/locations/factions/items/arcs detected in the ingested text (null if none were found).";

export const CONFIRM_INGEST_ENTITIES_DESCRIPTION =
	"Confirm a staged entityCandidates proposal from ingest_text: creates one entity per candidate. Pass candidateIndices (the 0-based positions of the candidates array returned by ingest_text) to create only a subset - omit it to create every staged candidate. Returns the created entity ids.";

export const GET_SOURCE_STATUS_DESCRIPTION =
	"Check the processing status of a source created via ingest_text (or file upload). Returns the source's id, status (pending, extracting, chunking, embedding, done, or error), and errorReason if status is error.";

export const LIST_SOURCES_DESCRIPTION =
	"List a campaign's ingested sources (from ingest_text or file upload). Direct call-through, no preview/confirm needed. Returns each source's id, name, type, status, sizeBytes, createdAt, and updatedAt — not its raw content or storage key.";

export const CORRECT_LORE_DESCRIPTION =
	"Preview a lore correction: given correction text plus exactly one of sourceId (all that source's non-superseded chunks), chunkIds (explicit targets), or entityId (attribution only — empty target set, a pure addition). Returns a token and preview payload without marking anything superseded. Summarize the proposed correction and what it would supersede to the user in plain language before calling confirm_correct_lore (separate tool) with the token to apply.";

export const CONFIRM_CORRECT_LORE_DESCRIPTION =
	"Confirm a previously-previewed correct_lore change-set: chunks + embeds the correction as new authoritative content and marks every target chunk superseded, all inside a single transaction. Returns the ids of the newly created chunks and the ids of the chunks marked superseded.";

export const GET_CHUNK_HISTORY_DESCRIPTION =
	"Look up what a chunk of lore used to say before a correction superseded it, given a chunkId from a prior query_lore/correct_lore call. Audit-only — call this when the user explicitly asks what changed or what used to be true, not proactively. Returns any correction event(s) that superseded this chunk (the replacement text, the new chunk ids it produced, and when), or an empty list if this chunk has never been superseded.";

export const ADD_ITEM_DESCRIPTION =
	"Add a new inventory item to a campaign. Direct write — no audit trail; built for fast in-session use. Pass a templateId from list_item_templates to fill in the name, description and value from that template — anything you pass explicitly wins, and later template changes don't reach the item. name is required without a templateId. Optionally assign it to an owning entity (pc, npc, location, etc) via ownerEntityId — omit it to place the item in the unassigned/shared party pool. Returns the created item.";

export const TRANSFER_ITEM_DESCRIPTION =
	"Reassign an existing inventory item to a different owning entity. Direct write — no audit trail; built for fast in-session use. Pass ownerEntityId: null instead to move it to the unassigned/shared party pool. Returns the updated item.";

export const ADJUST_WEALTH_DESCRIPTION =
	'Apply a positive or negative delta to a campaign\'s wealth. Direct write — no audit trail; built for fast in-session use. Optionally target a named denomination (defaults to "wealth") — rejects the adjustment if it would take the amount below 0. Returns the updated wealth row.';

export const LIST_INVENTORY_DESCRIPTION =
	"List a campaign's inventory items and current wealth. Optionally filter items to one entity's owned items with ownerEntityId — omit it for the whole campaign (all owners plus unassigned). Returns items and wealth.";

export const SAVE_ENCOUNTER_DESCRIPTION =
	'Save an encounter roster to a campaign: a name, optional freeform notes (terrain/narrative hook), and a list of members, each { entityId, count? } (count defaults to 1) — e.g. "goblin x 2" is one member referencing the goblin entity with count: 2, not two separate entries. Direct write — only ever inserts a new encounter, no preview/confirm needed. Every entityId must already exist in the campaign (look it up with get_entity/list_entities, or create it with create_entity first). Manual save only — this does not generate a roster from natural language. Returns the created encounter.';

export const GENERATE_ENCOUNTER_DESCRIPTION =
	'Preview an encounter built from a freeform description (e.g. "three goblins and a bugbear chieftain guard the bridge"): extracts the creature groups, matches each against the campaign\'s existing monster entities, and lists the rest as new-monster candidates. Takes campaignId, a name for the encounter, the description, and optional notes. Persists nothing — returns a token and a preview { matched: [{ entityId, name, type, count, requestedNames }], newMonsterCandidates: [{ name, count }] }. Roster matching is by name only, ignoring case, spacing and simple plurals. Fails with VALIDATION_ERROR if the description yields no creatures, a count that is not a whole number of at least 1, or more than 1000 of one creature. Summarize the proposed roster to the user in plain language — which monsters already exist and which would be created as new bare-name monster entities — before calling confirm_generate_encounter (separate tool) with the token. Confirm applies the whole preview or nothing; to adjust it, call generate_encounter again with a revised description. Assembles a roster only — no difficulty balancing, dice, or stat blocks.';

export const CONFIRM_GENERATE_ENCOUNTER_DESCRIPTION =
	"Confirm a generate_encounter preview: in one transaction, creates a bare-name monster entity for each newMonsterCandidates entry, then saves the encounter with every matched and newly created monster at its previewed count. Returns the created encounter plus createdEntityIds (the monsters it created); look its full roster up with get_encounter.";

export const LIST_ENCOUNTERS_DESCRIPTION =
	"List a campaign's saved encounters. Returns each encounter's id, name, notes, and a member-count summary (not full member detail — call get_encounter for that).";

export const GET_ENCOUNTER_DESCRIPTION =
	"Look up a single saved encounter by id, including its full member roster (each resolved to entityId, name, type, and count). Returns the encounter.";

export const UPDATE_ENCOUNTER_DESCRIPTION =
	"Preview a change to a saved encounter: its name, notes, and/or roster. Takes campaignId, encounterId, and at least one of name, notes (null clears them), or members — a list of { entityId, count? } (count defaults to 1) that replaces the whole roster, so include every member to keep (read the current one with get_encounter). Persists nothing — returns a token and a preview { before, after } holding only the fields given, with rosters as [{ entityId, name, count }]. Summarize the proposed change to the user in plain language before calling confirm_update_encounter (separate tool) with the token.";

export const CONFIRM_UPDATE_ENCOUNTER_DESCRIPTION =
	"Confirm an update_encounter preview, applying it in one transaction. Returns the updated encounter without its roster; use get_encounter for that.";

export const DELETE_ENCOUNTER_DESCRIPTION =
	"Preview permanently deleting a saved encounter. Takes campaignId and encounterId. Persists nothing — returns a token and a preview of what would be removed: the name, notes, and roster [{ entityId, name, count }]. The monsters and other entities in the roster are kept. Deletion cannot be undone, so summarize to the user in plain language what will be removed before calling confirm_delete_encounter (separate tool) with the token.";

export const CONFIRM_DELETE_ENCOUNTER_DESCRIPTION =
	"Confirm a delete_encounter preview: permanently removes the encounter and its roster. Returns the deleted encounter.";

export const DELETE_SOURCE_DESCRIPTION =
	"Preview permanently deleting an uploaded source document. Takes campaignId and sourceId (from list_sources). Persists nothing — returns a token and a preview of what would be removed: the source { id, name, type, status, createdAt }, chunkCount, the entities [{ id, name, type }] linked to it, and the corrections [{ id, correctionText, createdAt }] that would be lost with it. The entities are kept; only their link to the source is cleared. Deletion cannot be undone, so summarize the preview to the user in plain language, including any correction text that would be lost, before calling confirm_delete_source (separate tool) with the token.";

export const CONFIRM_DELETE_SOURCE_DESCRIPTION =
	"Confirm a delete_source preview: permanently removes the source, its lore chunks, the corrections the preview listed, and its uploaded file. Fails if a correction was added since the preview; run delete_source again. Returns { id, name, chunkCount, unlinkedEntityIds, removedCorrectionIds }.";

export const ENCOUNTER_DESCRIPTION =
	'Stateless combat utility actions — no persisted encounter state, no dice rolling. Two actions: "roll_initiative" takes a list of combatants (each with an already-decided initiative value) and returns them sorted descending by initiative, ties broken by input order. "apply_hp_delta" takes a current/max hp pair and a delta (negative for damage, positive for healing) and returns the clamped newHp (never below 0 or above max) plus a status of "healthy", "bloodied" (at or below 50% of max), or "down" (at 0).';

export const BORROW_ENTITY_DESCRIPTION =
	"Copy an entity from one campaign into another as an independent new row (a one-time fork, not a live link — the copy never syncs back). Direct write — only ever inserts a new row, no preview/confirm needed. Copies name/type/description verbatim; dmNotes carries over with a provenance line appended noting where it was borrowed from; lore-seeding attributes are not copied, replaced instead with a structured borrowedFrom record. No lore chunks, inventory, or session links are copied — the entity row alone. Returns the newly created entity in the destination campaign.";

export const DETECT_CONTRADICTIONS_DESCRIPTION =
	"Check for likely factual contradictions between recent campaign content and existing entity lore (e.g. an entity described as dead elsewhere but referenced as alive here). " +
	"Pass sourceId or sessionId to scope the check to one source or session; omit both to check the campaign's most recent source and session content. " +
	"Direct read — no preview/confirm needed. " +
	"For each candidate returned, summarize which entity is affected and the conflicting claims in plain language, and suggest correct_lore as the next step if the DM confirms it's a real contradiction — never just relay the raw JSON. " +
	"Returns an empty candidates array when nothing conflicts.";

export const CREATE_STAT_BLOCK_TEMPLATE_DESCRIPTION =
	"Save a stat-block template to the library shared by all campaigns: a name and an HTML/CSS body with placeholder tokens such as {{field}} and {{#each traits}}...{{/each}}. Direct write — only ever inserts a new template, no preview/confirm needed. The body is stored as written and is not validated. Saving does not select it: call set_campaign_stat_block_template for that. Returns the template's id, name, createdAt, and updatedAt (not the body).";

export const LIST_STAT_BLOCK_TEMPLATES_DESCRIPTION =
	"List the stat-block templates in the library shared by all campaigns, newest first. Returns each template's id, name, createdAt, and updatedAt (not the HTML body).";

export const SET_CAMPAIGN_STAT_BLOCK_TEMPLATE_DESCRIPTION =
	"Choose which stat-block template a campaign uses, with a templateId from list_stat_block_templates, or pass templateId: null to clear the choice. Direct write — no preview/confirm, no audit trail. Returns the updated campaign.";

export const CREATE_ITEM_TEMPLATE_DESCRIPTION =
	'Save an item template to the library shared by all campaigns: a name and a category (free text, e.g. "weapon", "armor", "consumable", "treasure" or "other"), with optional rarity, baseValue, weight, description (flavor text), and properties (an object of any further effects). Direct write — only ever inserts a new template, no preview/confirm needed. It does not add an item to any campaign\'s inventory. Returns the whole template.';

export const LIST_ITEM_TEMPLATES_DESCRIPTION =
	"List the item templates in the library shared by all campaigns, newest first. Returns each template in full, including its properties.";

export const HELP_DESCRIPTION =
	"Call this if you're unsure where to start. Returns a summary of QuestLog's workflow: uploading campaign documents, tracking sessions, and querying lore.";
