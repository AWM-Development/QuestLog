import { sql } from "drizzle-orm";
import {
	type AnyPgColumn,
	boolean,
	check,
	customType,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

/** Shape of the JSONB `sources` column on the `messages` table. */
export interface MessageSource {
	chunkId: string;
	sourceName: string;
	sourceId: string;
}

/** Shape of one entry in the JSONB `traits` and `actions` columns on `entities`. */
export interface StatBlockEntry {
	name: string;
	description: string;
}

/**
 * Custom pgvector column type. Drizzle has no native pgvector support, so
 * serialization is handled manually:
 *   toDriver:   number[] → "[0.1,0.2,...]"  (Postgres vector literal)
 *   fromDriver: "[0.1,0.2,...]" → number[]  (handles null/empty defensively)
 */
const vector = (name: string, dimensions: number) =>
	customType<{ data: number[]; driverParam: string }>({
		dataType() {
			return `vector(${dimensions})`;
		},
		toDriver(value: number[]): string {
			return `[${value.join(",")}]`;
		},
		fromDriver(value: unknown): number[] {
			if (value === null || value === undefined) return [];
			const str = String(value).trim();
			if (!str || str === "[]") return [];
			return str
				.slice(1, -1)
				.split(",")
				.map((v) => Number.parseFloat(v.trim()))
				.filter((n) => !Number.isNaN(n));
		},
	})(name);

// Global library with no campaignId: any campaign may select any template.
export const statBlockTemplates = pgTable("stat_block_templates", {
	id: uuid("id").defaultRandom().primaryKey(),
	name: text("name").notNull(),
	html: text("html").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull()
		.$onUpdate(() => new Date()),
});

// Global library with no campaignId: templates are shared by all campaigns.
export const itemTemplates = pgTable("item_templates", {
	id: uuid("id").defaultRandom().primaryKey(),
	name: text("name").notNull(),
	category: text("category").notNull(),
	rarity: text("rarity"),
	baseValue: integer("base_value"),
	weight: integer("weight"),
	description: text("description"),
	properties: jsonb("properties")
		.$type<Record<string, unknown>>()
		.notNull()
		.default({}),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull()
		.$onUpdate(() => new Date()),
});

// A function, so each table gets its own column builders.
const ruleTimestamps = () => ({
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull()
		.$onUpdate(() => new Date()),
});

// Global library with no campaignId: rule sets are shared by all campaigns.
export const ruleSets = pgTable("rule_sets", {
	id: uuid("id").defaultRandom().primaryKey(),
	key: text("key").notNull().unique(),
	name: text("name").notNull(),
	kind: text("kind").notNull(),
	gameSystem: text("game_system"),
	edition: text("edition"),
	creditText: text("credit_text"),
	status: text("status").notNull().default("active"),
	...ruleTimestamps(),
});

export const ruleEntries = pgTable(
	"rule_entries",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		ruleSetId: uuid("rule_set_id")
			.references(() => ruleSets.id)
			.notNull(),
		key: text("key").notNull(),
		kind: text("kind").notNull(),
		name: text("name").notNull(),
		otherNames: jsonb("other_names").$type<string[]>().notNull().default([]),
		text: text("text").notNull(),
		fields: jsonb("fields")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),
		embedding: vector("embedding", 1024),
		contentHash: text("content_hash").notNull(),
		status: text("status").notNull().default("active"),
		...ruleTimestamps(),
	},
	(table) => [
		unique("rule_entries_rule_set_id_key_unique").on(
			table.ruleSetId,
			table.key,
		),
		index("rule_entries_name_trgm_idx").using(
			"gin",
			sql`${table.name} gin_trgm_ops`,
		),
		index("rule_entries_text_trgm_idx").using(
			"gin",
			sql`${table.text} gin_trgm_ops`,
		),
		index("rule_entries_embedding_hnsw_idx").using(
			"hnsw",
			table.embedding.op("vector_cosine_ops"),
		),
	],
);

export const ruleEntryLinks = pgTable(
	"rule_entry_links",
	{
		fromEntryId: uuid("from_entry_id")
			.references(() => ruleEntries.id)
			.notNull(),
		toEntryId: uuid("to_entry_id")
			.references(() => ruleEntries.id)
			.notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.fromEntryId, table.toEntryId] }),
		index("rule_entry_links_to_entry_id_idx").using("btree", table.toEntryId),
	],
);

export const campaigns = pgTable("campaigns", {
	id: uuid("id").defaultRandom().primaryKey(),
	name: text("name").notNull(),
	description: text("description"),
	theme: text("theme").notNull(),
	gameSystem: text("game_system"),
	status: text("status").notNull().default("active"),
	statBlockTemplateId: uuid("stat_block_template_id").references(
		() => statBlockTemplates.id,
	),
	// No .references(): there is no parties table, only a shared value (G-024).
	partyId: uuid("party_id"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.notNull()
		.$onUpdate(() => new Date()),
});

export const sessions = pgTable(
	"sessions",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		sessionNumber: integer("session_number").notNull(),
		date: timestamp("date", { withTimezone: true }).defaultNow().notNull(),
		title: text("title"),
		summary: text("summary"),
		content: text("content").notNull(),
		// The last numbered save: who sent it and its number there (T-729).
		contentWriter: uuid("content_writer"),
		contentVersion: integer("content_version"),
		status: text("status").notNull().default("draft"),
		tags: jsonb("tags").$type<string[]>().default([]),
		dismissedEntityTexts: jsonb("dismissed_entity_texts")
			.$type<string[]>()
			.default([]),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("sessions_campaign_id_idx").using("btree", table.campaignId),
	],
);

export const entities = pgTable(
	"entities",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		sourceId: uuid("source_id").references(() => sources.id),
		name: text("name").notNull(),
		type: text("type").notNull(),
		summary: text("summary"),
		description: text("description"),
		attributes: jsonb("attributes")
			.$type<Record<string, unknown>>()
			.default({}),
		dmNotes: text("dm_notes"),
		status: text("status").notNull().default("active"),
		// Self-referential npc<->monster pairing (T-171, G-036) — a symmetric
		// 1:1 link, not an entity_relationships edge, since it's a well-defined
		// structural pairing rather than an arbitrary narrative relationship.
		// No type restriction enforced at the schema level; see entity.service.ts.
		linkedEntityId: uuid("linked_entity_id").references(
			(): AnyPgColumn => entities.id,
		),
		// Self-referential 1:many structural containment (T-183, G-053) — a
		// content-heavy entity's addressable sub-parts (e.g. a dungeon's rooms).
		// Structurally like linkedEntityId, but a plain parent pointer with no
		// symmetric-pairing logic. No type restriction at the schema level; see
		// entity.service.ts.
		parentEntityId: uuid("parent_entity_id").references(
			(): AnyPgColumn => entities.id,
		),
		// Stat block (T-175) — meaningful only for type "monster", null otherwise.
		armorClass: integer("armor_class"),
		hitPoints: integer("hit_points"),
		speed: jsonb("speed").$type<Record<string, number>>(),
		strength: integer("strength"),
		dexterity: integer("dexterity"),
		constitution: integer("constitution"),
		intelligence: integer("intelligence"),
		wisdom: integer("wisdom"),
		charisma: integer("charisma"),
		challengeRating: numeric("challenge_rating", { mode: "number" }),
		xp: integer("xp"),
		traits: jsonb("traits").$type<StatBlockEntry[]>(),
		actions: jsonb("actions").$type<StatBlockEntry[]>(),
		saves: jsonb("saves").$type<Record<string, number>>(),
		skills: jsonb("skills").$type<Record<string, number>>(),
		resistances: jsonb("resistances").$type<string[]>(),
		immunities: jsonb("immunities").$type<string[]>(),
		senses: jsonb("senses").$type<string[]>(),
		languages: jsonb("languages").$type<string[]>(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("entities_name_trgm_idx").using(
			"gin",
			sql`${table.name} gin_trgm_ops`,
		),
		index("entities_campaign_id_idx").using("btree", table.campaignId),
		index("entities_linked_entity_id_idx").using("btree", table.linkedEntityId),
		index("entities_parent_entity_id_idx").using("btree", table.parentEntityId),
	],
);

// No updatedAt: a session's entity links are recorded once at confirm time
// and not mutated afterward.
export const sessionEntities = pgTable("session_entities", {
	id: uuid("id").defaultRandom().primaryKey(),
	sessionId: uuid("session_id")
		.references(() => sessions.id)
		.notNull(),
	entityId: uuid("entity_id")
		.references(() => entities.id)
		.notNull(),
	matchType: text("match_type").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});

// No updatedAt: relationships are immutable edges in the knowledge graph.
// To change a relationship, delete and recreate it.
export const entityRelationships = pgTable(
	"entity_relationships",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		sourceEntityId: uuid("source_entity_id")
			.references(() => entities.id)
			.notNull(),
		targetEntityId: uuid("target_entity_id")
			.references(() => entities.id)
			.notNull(),
		label: text("label").notNull(),
		description: text("description"),
		weight: integer("weight"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("entity_relationships_campaign_id_idx").using(
			"btree",
			table.campaignId,
		),
	],
);

export const inventoryItems = pgTable(
	"inventory_items",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		// Null owner = unassigned/shared party pool; non-null can reference any
		// entity type, most commonly "pc" (party-carried) or "npc"/"location"
		// (loot not yet taken) — see T-142.
		ownerEntityId: uuid("owner_entity_id").references(() => entities.id),
		name: text("name").notNull(),
		description: text("description"),
		quantity: integer("quantity").notNull().default(1),
		value: integer("value"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("inventory_items_campaign_id_idx").using("btree", table.campaignId),
		index("inventory_items_owner_entity_id_idx").using(
			"btree",
			table.ownerEntityId,
		),
	],
);

// One row per continuous stint a `pc` spent in the party; both days inclusive,
// left_on null while still a member (G-044).
export const partyMemberships = pgTable(
	"party_memberships",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		entityId: uuid("entity_id")
			.references(() => entities.id)
			.notNull(),
		// Calendar days as YYYY-MM-DD strings. joined_on is null only for PCs
		// that predate this table.
		joinedOn: date("joined_on", { mode: "string" }),
		leftOn: date("left_on", { mode: "string" }),
		leftReason: text("left_reason"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("party_memberships_campaign_id_idx").using("btree", table.campaignId),
		uniqueIndex("party_memberships_open_entity_unique")
			.on(table.entityId)
			.where(sql`${table.leftOn} IS NULL`),
		check(
			"party_memberships_dates_check",
			sql`${table.leftOn} >= ${table.joinedOn}`,
		),
	],
);

// `denomination` is a column, not a fixed single row shape, so a future
// multi-denomination system is just additional rows — no migration needed
// then (T-142, G-023).
export const campaignWealth = pgTable(
	"campaign_wealth",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		denomination: text("denomination").notNull().default("wealth"),
		amount: integer("amount").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		unique("campaign_wealth_campaign_id_denomination_unique").on(
			table.campaignId,
			table.denomination,
		),
		index("campaign_wealth_campaign_id_idx").using("btree", table.campaignId),
	],
);

// A saved encounter: a name, freeform notes (terrain/narrative hook), and a
// roster of (entity, count) pairs via `encounterMembers` below. Manual save
// path only — no LLM/NL parsing (T-174, built on top of this table).
export const encounters = pgTable(
	"encounters",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		name: text("name").notNull(),
		notes: text("notes"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("encounters_campaign_id_idx").using("btree", table.campaignId),
	],
);

// One row per (entity, count) pair in an encounter's roster — e.g.
// "goblin x 2" is one row referencing the goblin entity with count: 2, not
// two separate entity rows.
export const encounterMembers = pgTable(
	"encounter_members",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		encounterId: uuid("encounter_id")
			.references(() => encounters.id)
			.notNull(),
		entityId: uuid("entity_id")
			.references(() => entities.id)
			.notNull(),
		count: integer("count").notNull().default(1),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("encounter_members_encounter_id_idx").using(
			"btree",
			table.encounterId,
		),
	],
);

export const sources = pgTable(
	"sources",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		name: text("name").notNull(),
		type: text("type").notNull(), // "file" | "pasted_text" (source kind)
		mimeType: text("mime_type"),
		storageKey: text("storage_key"),
		sizeBytes: integer("size_bytes"),
		hash: text("hash"),
		status: text("status").notNull().default("pending"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("sources_campaign_id_idx").using("btree", table.campaignId),
	],
);

export const chunks = pgTable(
	"chunks",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		sourceId: uuid("source_id").references(() => sources.id),
		sessionId: uuid("session_id").references(() => sessions.id),
		content: text("content").notNull(),
		embedding: vector("embedding", 1024),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
		status: text("status").notNull().default("active"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("chunks_campaign_id_idx").using("btree", table.campaignId),
		index("chunks_status_idx").using("btree", table.status),
		index("chunks_content_trgm_idx").using(
			"gin",
			sql`${table.content} gin_trgm_ops`,
		),
		index("chunks_embedding_hnsw_idx").using(
			"hnsw",
			table.embedding.op("vector_cosine_ops"),
		),
	],
);

// One row per confirm_correct_lore transaction — the audit trail T-152 adds
// so a superseded chunk's replacement is discoverable via get_chunk_history
// instead of evaporating once the transaction commits (G-025).
export const chunkCorrections = pgTable(
	"chunk_corrections",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		correctionText: text("correction_text").notNull(),
		supersededChunkIds: jsonb("superseded_chunk_ids")
			.$type<string[]>()
			.notNull()
			.default([]),
		createdChunkIds: jsonb("created_chunk_ids")
			.$type<string[]>()
			.notNull()
			.default([]),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("chunk_corrections_campaign_id_idx").using("btree", table.campaignId),
	],
);

export const conversations = pgTable(
	"conversations",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		title: text("title"),
		tags: jsonb("tags").$type<string[]>().default([]),
		status: text("status").notNull().default("active"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("conversations_campaign_id_idx").using("btree", table.campaignId),
	],
);

export const messages = pgTable("messages", {
	id: uuid("id").defaultRandom().primaryKey(),
	conversationId: uuid("conversation_id")
		.references(() => conversations.id)
		.notNull(),
	role: text("role").$type<"user" | "assistant">().notNull(),
	content: text("content").notNull(),
	sources: jsonb("sources").$type<MessageSource[]>(),
	inputTokens: integer("input_tokens"),
	outputTokens: integer("output_tokens"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});

// Rows with `confirmedAt` set double as the audit log for MCP writes: what
// changed (payload/appliedResult), when (confirmedAt), which tool (toolName).
export const writeRequests = pgTable(
	"write_requests",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		campaignId: uuid("campaign_id")
			.references(() => campaigns.id)
			.notNull(),
		toolName: text("tool_name").notNull(),
		payload: jsonb("payload").$type<unknown>().notNull(),
		appliedResult: jsonb("applied_result").$type<unknown>(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
		// Set by an atomic conditional UPDATE at the start of confirm(), before
		// applyFn runs — the claim mechanism itself, distinct from confirmedAt.
		// Cleared (not confirmedAt) if applyFn throws, so the token stays
		// retryable. See write-request.service.ts.
		claimedAt: timestamp("claimed_at", { withTimezone: true }),
	},
	(table) => [
		index("write_requests_campaign_id_idx").using("btree", table.campaignId),
	],
);

/**
 * The number of the passphrase a sign-in was made under (`accessPassphrases`).
 * The default covers a row written without one.
 */
const passphraseGenerationColumn = () =>
	integer("passphrase_generation").notNull().default(1);

// Single fixed-identity OAuth 2.1 shim for the remote MCP endpoint (M-REMOTE.2)
// — Dynamic Client Registration, not a real multi-tenant IdP. Clients are
// public (PKCE, no client_secret), so client_id is a public identifier, not
// a secret. The bearer-secret columns (code, access_token, refresh_token)
// store a SHA-256 hash of the opaque random value handed to the caller,
// never the raw value, so a DB leak alone doesn't yield usable credentials.
export const mcpOauthClients = pgTable("mcp_oauth_clients", {
	clientId: text("client_id").primaryKey(),
	redirectUri: text("redirect_uri").notNull(),
	registeredAt: timestamp("registered_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});

export const mcpOauthCodes = pgTable(
	"mcp_oauth_codes",
	{
		code: text("code").primaryKey(),
		clientId: text("client_id")
			.references(() => mcpOauthClients.clientId)
			.notNull(),
		codeChallenge: text("code_challenge").notNull(),
		resource: text("resource").notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		used: boolean("used").notNull().default(false),
		passphraseGeneration: passphraseGenerationColumn(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("mcp_oauth_codes_client_id_idx").using("btree", table.clientId),
	],
);

export const mcpOauthTokens = pgTable(
	"mcp_oauth_tokens",
	{
		accessToken: text("access_token").primaryKey(),
		refreshToken: text("refresh_token").notNull().unique(),
		clientId: text("client_id")
			.references(() => mcpOauthClients.clientId)
			.notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		passphraseGeneration: passphraseGenerationColumn(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
	},
	(table) => [
		index("mcp_oauth_tokens_client_id_idx").using("btree", table.clientId),
	],
);

// Website sign-in sessions: Docs/implementation-notes.d/T-223.md.
export const webSessions = pgTable("web_sessions", {
	secretHash: text("secret_hash").primaryKey(),
	expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
	passphraseGeneration: passphraseGenerationColumn(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});

// One row per server: Docs/wiki/Website-sign-in.md.
export const accessPassphrases = pgTable("access_passphrases", {
	generation: integer("generation").primaryKey(),
	salt: text("salt").notNull(),
	hash: text("hash").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.defaultNow()
		.notNull(),
});
