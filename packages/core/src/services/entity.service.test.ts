import {
	EntityCreateInput,
	type EntityType,
	EntityUpdateInput,
} from "@questlog/shared";
import { eq, sql } from "drizzle-orm";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { chunks, entities, sources } from "../db/schema/index.js";
import {
	basisVector,
	createTestDb,
	deleteCampaignTree,
	similarityVector,
} from "../db/test-helpers.js";
import {
	AmbiguousEntityError,
	NotFoundError,
	ValidationError,
} from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { entityService, extractExcerpt } from "./entity.service.js";
import type { LlmService } from "./llm.service.js";
import { partyService } from "./party.service.js";
import type { FetchFn } from "./voyage.client.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

/** Mock fetch that always returns a fixed embedding for the query — decouples createSeeded tests from the Voyage AI API. */
function createMockFetch(embedding: number[]): FetchFn {
	return vi.fn().mockImplementation(async () => ({
		ok: true,
		json: async () => ({ data: [{ embedding, index: 0 }] }),
	})) as unknown as FetchFn;
}

/** Mock structured-extraction client — decouples detectCandidates tests from the real Anthropic API (mirrors createMockFetch's role for Voyage). */
function createMockLlmService(
	candidates: Array<{
		name: string;
		entityType: string;
		description: string;
		startIndex: number;
		endIndex: number;
	}>,
): Pick<LlmService, "callClaudeStructured"> {
	return {
		callClaudeStructured: vi.fn().mockResolvedValue({
			data: { candidates },
			usage: { inputTokens: 0, outputTokens: 0 },
		}),
	};
}

async function insertEntity(
	campaignId: string,
	name: string,
	type = "npc",
): Promise<{ id: string }> {
	const rows = await db.execute(sql`
      INSERT INTO entities (campaign_id, name, type)
      VALUES (${campaignId}, ${name}, ${type})
      RETURNING id
    `);
	return rows[0] as { id: string };
}

/**
 * Labelled session-style sentences for `detectSpans`. Every name and sentence
 * is invented. One campaign: `SESSION_CAST` is its entities, and a name listed
 * twice is two entities.
 */
const SESSION_CAST = [
	"Strahd",
	"Doran",
	"Ash",
	"Pip",
	"The Ember",
	"Mira Duskwood",
	"Vessik Harrowgate",
	"Lantern Guild",
	"Captain Sorrel",
	"The Salt Choir",
	"Thornwick",
	"Quillon",
	"Brindle",
	"Garrow",
	"Mossgate",
	"Ilse Varn",
	"Hollow Crown",
	"Room 2",
	"Room 13",
	"Aldric",
	"Aldric",
] as const;

interface SessionMention {
	text: string;
	/** Entities the sentence names exactly, in order of appearance. */
	exact?: string[];
	/** Misspellings, as [words written, entity meant]. */
	typos?: [string, string][];
}

const SESSION_MENTIONS: SessionMention[] = [
	// common words that look like a name
	{ text: "They sailed out across the sea at dawn." },
	{ text: "A flash of light filled the cellar." },
	{ text: "The ashes were still warm when we arrived." },
	{ text: "Everyone agreed the plan was the best one." },
	{ text: "We stopped at the inn for the evening." },
	{ text: "The hearth had burned down to embers." },
	{ text: "The goblins lit their pipes and waited." },
	{ text: "He washed the mud off his boots." },
	{ text: "The crowd gathered in the hollow." },
	{ text: "A thorn wicked its way into her glove." },
	{ text: "The guard had a lantern and little else." },
	{ text: "Someone left the door open to the courtyard." },
	// a short name inside a longer word
	{ text: "The pipers played while Pip counted coins.", exact: ["Pip"] },
	{ text: "Ashby is a town we have not visited yet." },
	{ text: "The washerwoman asked Ash for help.", exact: ["Ash"] },
	{ text: "Ash-grey clouds rolled over the pass." },
	{ text: "The dorans of the valley are a kind of bird." },
	// possessives and punctuation
	{ text: "Doran's horse threw a shoe.", exact: ["Doran"] },
	{ text: "We searched Mira Duskwood’s cabin.", exact: ["Mira Duskwood"] },
	{ text: "Quillon'll meet us at the bridge.", exact: ["Quillon"] },
	{ text: '"Brindle," she whispered, "run."', exact: ["Brindle"] },
	{ text: "The party (and Garrow) slept badly.", exact: ["Garrow"] },
	{ text: "They reached Mossgate.", exact: ["Mossgate"] },
	{ text: "ILSE VARN signed the contract.", exact: ["Ilse Varn"] },
	{
		text: "The Lantern  Guild raised its prices.",
		exact: ["Lantern Guild"],
	},
	{ text: "The Ember burned all night.", exact: ["The Ember"] },
	{
		text: "Captain Sorrel arrested Doran at the docks.",
		exact: ["Captain Sorrel", "Doran"],
	},
	{
		text: "Strahd watched Vessik Harrowgate leave Thornwick.",
		exact: ["Strahd", "Vessik Harrowgate", "Thornwick"],
	},
	{
		text: "The Salt Choir sang for the Hollow Crown.",
		exact: ["The Salt Choir", "Hollow Crown"],
	},
	// typos
	{ text: "Straahd walked through the mist.", typos: [["Straahd", "Strahd"]] },
	{
		text: "We never found Thornwik on the map.",
		typos: [["Thornwik", "Thornwick"]],
	},
	{ text: "Quillion offered to pay.", typos: [["Quillion", "Quillon"]] },
	{ text: "Brindel kept watch.", typos: [["Brindel", "Brindle"]] },
	{ text: "Garow lost the dice game.", typos: [["Garow", "Garrow"]] },
	{
		text: "Mira Duskwod tracked the wolves.",
		typos: [["Mira Duskwod", "Mira Duskwood"]],
	},
	{
		text: "Vesik Harrowgate sent a letter.",
		typos: [["Vesik Harrowgate", "Vessik Harrowgate"]],
	},
	{
		text: "The Lantern Gild closed early.",
		typos: [["Lantern Gild", "Lantern Guild"]],
	},
	// two entities of one name
	{ text: "Aldric was mentioned at the tavern.", exact: ["Aldric"] },
	{ text: "Nobody in Aldric trusts Doran.", exact: ["Aldric", "Doran"] },
	// numbered rooms
	{ text: "We took the key from room 12." },
	{ text: "The trap in Room 2 went off.", exact: ["Room 2"] },
	{ text: "Room 13 was empty, and so was room 3.", exact: ["Room 13"] },
	{ text: "They barricaded room 20 and rested." },
	{ text: "Rooom 2 smelled of smoke.", typos: [["Rooom 2", "Room 2"]] },
];

describe("entityService.detectSpans", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("returns empty array when campaign has no entities", async () => {
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text: "Strahd appeared at the gate",
			dismissedEntityTexts: [],
		});
		expect(spans).toEqual([]);
	});

	it("returns empty array when text has no matches", async () => {
		await insertEntity(campaignId, "Strahd");
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text: "Nothing interesting happened today",
			dismissedEntityTexts: [],
		});
		expect(spans).toEqual([]);
	});

	it("detects exact match case-insensitively with correct indices", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		const text = "Strahd appeared at the gate";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: [],
		});
		expect(spans).toHaveLength(1);
		expect(spans[0]?.entityId).toBe(entity.id);
		expect(spans[0]?.entityName).toBe("Strahd");
		expect(spans[0]?.entityType).toBe("npc");
		expect(spans[0]?.startIndex).toBe(0);
		expect(spans[0]?.endIndex).toBe(6);
		expect(spans[0]?.matchType).toBe("confirmed");
	});

	it("detects fuzzy match with typo, as a suggestion", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		const text = "Straahd walked through the mist";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: [],
		});
		expect(spans).toHaveLength(1);
		expect(spans[0]?.entityId).toBe(entity.id);
		expect(spans[0]?.entityName).toBe("Strahd");
		expect(spans[0]?.matchType).toBe("ambiguous");
		expect(spans[0]?.candidates).toEqual([{ id: entity.id, name: "Strahd" }]);
	});

	it("detects multiple non-overlapping entities", async () => {
		const strahd = await insertEntity(campaignId, "Strahd");
		const ravenloft = await insertEntity(
			campaignId,
			"Castle Ravenloft",
			"location",
		);
		const text = "Strahd rules from Castle Ravenloft";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: [],
		});
		expect(spans).toHaveLength(2);
		const names = spans.map((s) => s.entityName).sort();
		expect(names).toContain("Strahd");
		expect(names).toContain("Castle Ravenloft");
		// No overlaps
		const strahdSpan = spans.find((s) => s.entityId === strahd.id);
		const ravenloftSpan = spans.find((s) => s.entityId === ravenloft.id);
		expect(strahdSpan).toBeDefined();
		expect(ravenloftSpan).toBeDefined();
		expect(strahdSpan?.endIndex).toBeLessThanOrEqual(
			ravenloftSpan?.startIndex ?? 0,
		);
	});

	it("prefers longer match when both entity names match at same position", async () => {
		await insertEntity(campaignId, "Guard", "npc");
		await insertEntity(campaignId, "Guard Captain", "npc");
		const text = "The Guard Captain entered the room";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: [],
		});
		// Longer match "Guard Captain" should win over shorter "Guard"
		const names = spans.map((s) => s.entityName);
		expect(names).toContain("Guard Captain");
		expect(names).not.toContain("Guard");
	});

	it("excludes spans whose normalized text is in dismissedEntityTexts", async () => {
		await insertEntity(campaignId, "Strahd");
		const text = "Strahd appeared at the gate";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: ["strahd"],
		});
		expect(spans).toEqual([]);
	});

	it("marks span as ambiguous when two distinct entities match the same span", async () => {
		await insertEntity(campaignId, "Strahd", "npc");
		await insertEntity(campaignId, "Strahd", "arc");
		const text = "Strahd loomed over the village";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: [],
		});
		expect(spans).toHaveLength(1);
		expect(spans[0]?.matchType).toBe("ambiguous");
		expect(spans[0]?.candidates.length).toBeGreaterThanOrEqual(2);
	});

	it("excludes an archived entity sharing a name with an active one — only the active entity appears", async () => {
		const active = await insertEntity(campaignId, "Strahd", "npc");
		const archived = await insertEntity(campaignId, "Strahd", "npc");
		await entityService.archive(db, campaignId, archived.id);
		const text = "Strahd loomed over the village";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: [],
		});
		expect(spans).toHaveLength(1);
		expect(spans[0]?.matchType).toBe("confirmed");
		expect(spans[0]?.entityId).toBe(active.id);
		expect(spans[0]?.candidates).toEqual([]);
	});

	it("produces zero spans when the text mentions only an archived entity", async () => {
		const archived = await insertEntity(campaignId, "Strahd", "npc");
		await entityService.archive(db, campaignId, archived.id);
		const text = "Strahd appeared at the gate";
		const spans = await entityService.detectSpans(db, {
			campaignId,
			text,
			dismissedEntityTexts: [],
		});
		expect(spans).toEqual([]);
	});

	async function spansFor(text: string) {
		const spans = await entityService.detectSpans(db, { campaignId, text });
		return spans.map((s) => ({
			written: text.slice(s.startIndex, s.endIndex),
			name: s.entityName,
			matchType: s.matchType,
		}));
	}

	it.each([
		"A flash of light",
		"Ashes everywhere",
		"Ash-grey clouds",
		"They wore half-Ash masks",
		"Ash2 is a password",
		"O'Ash was there",
		"Ash'ka bowed",
	])("does not find a name inside another word: %s", async (text) => {
		await insertEntity(campaignId, "Ash");
		expect(await spansFor(text)).toEqual([]);
	});

	it.each([
		"Ash's knife",
		"Ash’d gone",
		"Ash'll know",
		"'Ash' she said",
		"Then Ash- nobody else",
	])("finds a whole-word name, covering the name only: %s", async (text) => {
		await insertEntity(campaignId, "Ash");
		expect(await spansFor(text)).toEqual([
			{ written: "Ash", name: "Ash", matchType: "confirmed" },
		]);
	});

	it("accepts any run of spaces, either apostrophe, and accented letters", async () => {
		await insertEntity(campaignId, "Ysolde's Rest");
		await insertEntity(campaignId, "Ren");
		expect(await spansFor("At Ysolde’s \n Rest, René slept.")).toEqual([
			{
				written: "Ysolde’s \n Rest",
				name: "Ysolde's Rest",
				matchType: "confirmed",
			},
		]);
	});

	it("skips an entity with an empty name", async () => {
		await insertEntity(campaignId, "");
		expect(await spansFor("Strahd waits")).toEqual([]);
	});

	it("keeps an exact name over a longer close match that overlaps it", async () => {
		await insertEntity(campaignId, "Guard");
		await insertEntity(campaignId, "Guard Captain");
		expect(await spansFor("The Guard Captains left")).toEqual([
			{ written: "Guard", name: "Guard", matchType: "confirmed" },
		]);
	});

	it("never offers a name that differs only by its number", async () => {
		await insertEntity(campaignId, "Room 2");
		expect(await spansFor("from room 12")).toEqual([]);
	});

	it("labelled sample: confirms every exact mention and nothing else", async () => {
		const ids = new Map<string, number>();
		for (const name of SESSION_CAST) {
			await insertEntity(campaignId, name);
			ids.set(name, (ids.get(name) ?? 0) + 1);
		}
		const close = { found: 0, missed: 0, wrong: 0 };

		for (const sample of SESSION_MENTIONS) {
			const spans = await entityService.detectSpans(db, {
				campaignId,
				text: sample.text,
			});
			const exact = sample.exact ?? [];
			expect(
				spans
					.filter((s) => s.matchType === "confirmed")
					.map((s) => s.entityName),
				sample.text,
			).toEqual(exact.filter((name) => ids.get(name) === 1));
			for (const name of exact.filter((n) => (ids.get(n) ?? 0) > 1)) {
				const span = spans.find((s) => s.entityName === name);
				expect(span?.matchType, sample.text).toBe("ambiguous");
				expect(span?.candidates.map((c) => c.name)).toEqual([name, name]);
			}

			const suggested = spans
				.filter((s) => !exact.includes(s.entityName))
				.map((s) => ({
					written: sample.text.slice(s.startIndex, s.endIndex),
					name: s.entityName,
				}));
			const typos = sample.typos ?? [];
			const found = typos.filter(([written, name]) =>
				suggested.some((s) => s.written === written && s.name === name),
			).length;
			close.found += found;
			close.missed += typos.length - found;
			close.wrong += suggested.length - found;
		}

		expect(SESSION_MENTIONS.length).toBeGreaterThanOrEqual(40);
		// The counts the threshold was chosen on — see Docs/wiki/Entities.md.
		expect(close).toEqual({ found: 6, missed: 3, wrong: 1 });
	});
});

describe("entityService.getById", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("returns the entity for a matching id and campaign", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		const found = await entityService.getById(db, campaignId, entity.id);
		expect(found.id).toBe(entity.id);
		expect(found.name).toBe("Strahd");
	});

	it("throws NotFoundError for an id that does not exist", async () => {
		await expect(
			entityService.getById(
				db,
				campaignId,
				"00000000-0000-0000-0000-000000000000",
			),
		).rejects.toThrow(NotFoundError);
	});

	it("throws NotFoundError when the entity belongs to a different campaign", async () => {
		const otherCampaign = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const entity = await insertEntity(otherCampaign.id, "Strahd");
		await expect(
			entityService.getById(db, campaignId, entity.id),
		).rejects.toThrow(NotFoundError);
	});

	it("still returns an archived entity's full row, unfiltered", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		await entityService.archive(db, campaignId, entity.id);
		const found = await entityService.getById(db, campaignId, entity.id);
		expect(found.id).toBe(entity.id);
		expect(found.status).toBe("archived");
	});
});

describe("entityService.getByName", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("returns the entity for an exact name match", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		const found = await entityService.getByName(db, campaignId, "Strahd");
		expect(found.id).toBe(entity.id);
	});

	it("returns the correct entity via fuzzy match on a typo'd name", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		const found = await entityService.getByName(db, campaignId, "Sthrahd");
		expect(found.id).toBe(entity.id);
	});

	it("throws NotFoundError when nothing clears the fuzzy match threshold", async () => {
		await insertEntity(campaignId, "Strahd");
		await expect(
			entityService.getByName(db, campaignId, "Zzyzx Nonexistent"),
		).rejects.toThrow(NotFoundError);
	});

	it("does not match an archived entity by default", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		await entityService.archive(db, campaignId, entity.id);
		await expect(
			entityService.getByName(db, campaignId, "Strahd"),
		).rejects.toThrow(NotFoundError);
	});

	it("matches an archived entity when includeArchived is true", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		await entityService.archive(db, campaignId, entity.id);
		const found = await entityService.getByName(db, campaignId, "Strahd", true);
		expect(found.id).toBe(entity.id);
	});
});

describe("entityService.list with type filter", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("returns all entities when type is omitted", async () => {
		await insertEntity(campaignId, "Strahd", "npc");
		await insertEntity(campaignId, "Castle Ravenloft", "location");
		const results = await entityService.list(db, campaignId);
		expect(results).toHaveLength(2);
	});

	it("returns only the matching subset when type is passed", async () => {
		await insertEntity(campaignId, "Strahd", "npc");
		await insertEntity(campaignId, "Castle Ravenloft", "location");
		const results = await entityService.list(db, campaignId, "npc");
		expect(results).toHaveLength(1);
		expect(results[0]?.name).toBe("Strahd");
	});

	it("excludes archived entities by default", async () => {
		const active = await insertEntity(campaignId, "Strahd", "npc");
		const archived = await insertEntity(campaignId, "Castle Ravenloft");
		await entityService.archive(db, campaignId, archived.id);

		const results = await entityService.list(db, campaignId);
		expect(results).toHaveLength(1);
		expect(results[0]?.id).toBe(active.id);
	});

	it("includes archived entities when includeArchived is true", async () => {
		const active = await insertEntity(campaignId, "Strahd", "npc");
		const archived = await insertEntity(campaignId, "Castle Ravenloft");
		await entityService.archive(db, campaignId, archived.id);

		const results = await entityService.list(db, campaignId, undefined, true);
		expect(results).toHaveLength(2);
		expect(results.map((r) => r.id).sort()).toEqual(
			[active.id, archived.id].sort(),
		);
	});
});

describe("entityService.archive / unarchive", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("sets status to archived, scoped to the campaign", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		const archived = await entityService.archive(db, campaignId, entity.id);
		expect(archived.status).toBe("archived");
	});

	it("throws NotFoundError archiving a bogus entityId", async () => {
		await expect(
			entityService.archive(
				db,
				campaignId,
				"00000000-0000-0000-0000-000000000000",
			),
		).rejects.toThrow(NotFoundError);
	});

	it("throws NotFoundError archiving an entity from a different campaign", async () => {
		const otherCampaign = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const entity = await insertEntity(otherCampaign.id, "Strahd");
		await expect(
			entityService.archive(db, campaignId, entity.id),
		).rejects.toThrow(NotFoundError);
	});

	it("sets status back to active", async () => {
		const entity = await insertEntity(campaignId, "Strahd");
		await entityService.archive(db, campaignId, entity.id);
		const unarchived = await entityService.unarchive(db, campaignId, entity.id);
		expect(unarchived.status).toBe("active");
	});

	it("throws NotFoundError unarchiving a bogus entityId", async () => {
		await expect(
			entityService.unarchive(
				db,
				campaignId,
				"00000000-0000-0000-0000-000000000000",
			),
		).rejects.toThrow(NotFoundError);
	});

	it("leaves other entities/campaigns untouched", async () => {
		const target = await insertEntity(campaignId, "Strahd");
		const other = await insertEntity(campaignId, "Ireena");
		await entityService.archive(db, campaignId, target.id);

		const untouched = await entityService.getById(db, campaignId, other.id);
		expect(untouched.status).toBe("active");
	});
});

describe("entityService.create", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("stores the given attributes on the entity", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Vespera Nightveil",
			type: "npc",
			attributes: { extractedFrom: "00000000-0000-0000-0000-000000000000" },
		});

		expect(entity.attributes).toEqual({
			extractedFrom: "00000000-0000-0000-0000-000000000000",
		});
	});

	it("defaults attributes to an empty object when omitted", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Ismark",
			type: "npc",
		});

		expect(entity.attributes).toEqual({});
	});

	it("accepts the 'pc' entity type (T-142) — validator and creation path", async () => {
		expect(() =>
			EntityCreateInput.parse({
				campaignId,
				name: "Aria Stormwind",
				type: "pc",
			}),
		).not.toThrow();

		const entity = await entityService.create(db, {
			campaignId,
			name: "Aria Stormwind",
			type: "pc",
		});

		expect(entity.type).toBe("pc");
	});

	it("stores dmNotes when provided (T-161), separate from description", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Vespera Nightveil",
			type: "npc",
			description: "A hooded merchant.",
			dmNotes: "Secretly a Voss agent.",
		});

		expect(entity.description).toBe("A hooded merchant.");
		expect(entity.dmNotes).toBe("Secretly a Voss agent.");
	});

	it("defaults dmNotes to null when omitted", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Ismark",
			type: "npc",
		});

		expect(entity.dmNotes).toBeNull();
	});
});

describe("entityService.update", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("sets and overwrites stat-block fields, leaving the others (T-175)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Ash Wolf",
			type: "monster",
			armorClass: 13,
			languages: ["Common"],
		});

		const updated = await entityService.update(db, {
			id: entity.id,
			campaignId,
			languages: ["Goblin"],
			challengeRating: 0.125,
		});

		expect(updated).toMatchObject({
			armorClass: 13,
			languages: ["Goblin"],
			challengeRating: 0.125,
			hitPoints: null,
		});
	});

	it("accepts an update holding only a stat-block field (T-175)", () => {
		const ids = { campaignId, entityId: campaignId };

		expect(EntityUpdateInput.safeParse({ ...ids, xp: 0 }).success).toBe(true);
		expect(EntityUpdateInput.safeParse(ids).success).toBe(false);
	});

	it("bounds stat-block values (T-175)", () => {
		const base = { campaignId, name: "Ash Wolf", type: "monster" };
		const accepts = (fields: Record<string, unknown>) =>
			EntityCreateInput.safeParse({ ...base, ...fields }).success;
		const tooMany = Array.from({ length: 51 }, (_, i) => `entry ${i}`);

		expect(accepts({ saves: { str: -1 }, challengeRating: 3.5 })).toBe(true);
		expect(accepts({ armorClass: -1 })).toBe(false);
		expect(accepts({ hitPoints: 1.5 })).toBe(false);
		expect(accepts({ challengeRating: -0.5 })).toBe(false);
		expect(accepts({ speed: { walk: "30" } })).toBe(false);
		expect(accepts({ languages: tooMany })).toBe(false);
		expect(
			accepts({ skills: Object.fromEntries(tooMany.map((k) => [k, 1])) }),
		).toBe(false);
		expect(
			accepts({ actions: [{ name: "Bite", description: "x".repeat(2001) }] }),
		).toBe(false);
	});

	it("updates dmNotes independently of description (T-161)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Vespera Nightveil",
			type: "npc",
			description: "A hooded merchant.",
			dmNotes: "Secretly a Voss agent.",
		});

		const updated = await entityService.update(db, {
			id: entity.id,
			campaignId,
			dmNotes: "Secretly a Voss agent, now turned double agent.",
		});

		expect(updated.description).toBe("A hooded merchant.");
		expect(updated.dmNotes).toBe(
			"Secretly a Voss agent, now turned double agent.",
		);
	});

	it("leaves dmNotes untouched when not in the update payload", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Vespera Nightveil",
			type: "npc",
			dmNotes: "Secretly a Voss agent.",
		});

		const updated = await entityService.update(db, {
			id: entity.id,
			campaignId,
			name: "Vespera Nightveil-Voss",
		});

		expect(updated.name).toBe("Vespera Nightveil-Voss");
		expect(updated.dmNotes).toBe("Secretly a Voss agent.");
	});
});

describe("entityService.createSeeded", () => {
	// contextService.searchChunks' keywordSearch opens its own db.transaction()
	// (T-015) — doesn't compose with a raw BEGIN/ROLLBACK wrapper on the same
	// connection (.claude/rules/backend.md "Test DB pattern"); use explicit
	// FK-safe cleanup instead, same as context.service.test.ts.
	let campaignId: string;
	let sourceId: string;

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;

		const [source] = await db
			.insert(sources)
			.values({ campaignId, name: "primer.md", type: "file", status: "done" })
			.returning();
		sourceId = source?.id ?? "";
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	it("seeds description and attributes.seededFrom when a chunk clears the threshold", async () => {
		const [chunk] = await db
			.insert(chunks)
			.values({
				campaignId,
				sourceId,
				content: "Mira Duskwood patrols the Old Road near Ashfall Peak.",
				embedding: basisVector(0),
				metadata: { position: 0 },
			})
			.returning();

		const result = await entityService.createSeeded(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			fetchFn: createMockFetch(basisVector(0)),
		});

		expect(result.seeded).toBe(true);
		expect(result.entity.description).toContain(
			"Mira Duskwood patrols the Old Road",
		);
		expect(result.entity.attributes).toMatchObject({
			seededFrom: { chunkIds: [chunk?.id], confidence: expect.any(Number) },
		});
		expect(result.citations).toEqual(
			expect.arrayContaining([expect.objectContaining({ chunkId: chunk?.id })]),
		);
		expect(result.confidence).toBeGreaterThan(0);
	});

	it("appends the seeded draft after a caller-supplied description rather than replacing it", async () => {
		await db.insert(chunks).values({
			campaignId,
			sourceId,
			content: "Mira Duskwood patrols the Old Road near Ashfall Peak.",
			embedding: basisVector(0),
			metadata: { position: 0 },
		});

		const result = await entityService.createSeeded(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			description: "A grizzled road warden.",
			fetchFn: createMockFetch(basisVector(0)),
		});

		expect(
			result.entity.description?.startsWith("A grizzled road warden."),
		).toBe(true);
		expect(result.entity.description).toContain("Seeded from lore:");
		expect(result.entity.description).toContain(
			"Mira Duskwood patrols the Old Road",
		);
	});

	it("does not seed when the best match is below threshold, but still returns it as a citation", async () => {
		const [chunk] = await db
			.insert(chunks)
			.values({
				campaignId,
				sourceId,
				content: "The tavern serves watered-down ale.",
				// Orthogonal to the query embedding (basisVector(0)) -> score 0.
				embedding: basisVector(1),
				metadata: { position: 0 },
			})
			.returning();

		const result = await entityService.createSeeded(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			fetchFn: createMockFetch(basisVector(0)),
		});

		expect(result.seeded).toBe(false);
		expect(result.entity.description).toBeNull();
		expect(result.entity.attributes).toEqual({});
		expect(result.citations).toEqual(
			expect.arrayContaining([expect.objectContaining({ chunkId: chunk?.id })]),
		);
	});

	it("leaves the description unset when no lore matches at all", async () => {
		const result = await entityService.createSeeded(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			fetchFn: createMockFetch(basisVector(0)),
		});

		expect(result.seeded).toBe(false);
		expect(result.entity.description).toBeNull();
		expect(result.citations).toEqual([]);
		expect(result.confidence).toBe(0);
	});

	it("lists each source's excerpt separately when matches span more than one source", async () => {
		const [source2] = await db
			.insert(sources)
			.values({ campaignId, name: "second.md", type: "file", status: "done" })
			.returning();

		await db.insert(chunks).values([
			{
				campaignId,
				sourceId,
				content: "Mira Duskwood patrols the Old Road.",
				embedding: basisVector(0),
				metadata: { position: 0 },
			},
			{
				campaignId,
				sourceId: source2?.id,
				content: "Mira Duskwood once served in the Ashfall Watch.",
				embedding: basisVector(0),
				metadata: { position: 0 },
			},
		]);

		const result = await entityService.createSeeded(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			fetchFn: createMockFetch(basisVector(0)),
		});

		expect(result.entity.description).toContain("Old Road");
		expect(result.entity.description).toContain("Ashfall Watch");
		expect(result.entity.description).toContain("primer.md");
		expect(result.entity.description).toContain("second.md");
	});

	it("seeds from the highest-scoring chunk even when a more recent, lower-scoring chunk ranks first by combinedScore", async () => {
		// searchChunks sorts by combinedScore (recency-blended), not raw score.
		// An older chunk clearing the threshold on raw score can rank behind a
		// newer, sub-threshold chunk — the gate must scan all results for the
		// max raw score, not just trust array position 0.
		// Content deliberately avoids the query's tokens (the entity's name and
		// type) so pg_trgm's keyword-search leg doesn't also match and boost
		// these chunks (`dualMatchBoost`) — this test isolates vector score only.
		await db.insert(chunks).values([
			{
				campaignId,
				sourceId,
				content: "A road warden patrols alone near the old bridge at dusk.",
				embedding: similarityVector(0, 0.72, 1),
				metadata: { position: 0 },
				createdAt: new Date("2020-01-01T00:00:00Z"),
			},
			{
				campaignId,
				sourceId,
				content: "An officer was seen recently, otherwise unremarkable.",
				embedding: similarityVector(0, 0.69, 2),
				metadata: { position: 1 },
				createdAt: new Date(),
			},
		]);

		const result = await entityService.createSeeded(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			fetchFn: createMockFetch(basisVector(0)),
		});

		expect(result.seeded).toBe(true);
		expect(result.confidence).toBeCloseTo(0.72, 1);
		expect(result.entity.description).toContain("road warden");
	});
});

describe("entityService.appendToDescription", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("appends to an existing description with a separator", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Strahd",
			type: "npc",
			description: "The vampire lord of Barovia.",
		});

		const updated = await entityService.appendToDescription(
			db,
			campaignId,
			entity.id,
			"Seen prowling the castle halls at night.",
		);

		expect(updated.description).toBe(
			"The vampire lord of Barovia.\n\nSeen prowling the castle halls at night.",
		);
	});

	it("sets the description when none exists yet", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Ismark",
			type: "npc",
		});

		const updated = await entityService.appendToDescription(
			db,
			campaignId,
			entity.id,
			"Met the party at the tavern.",
		);

		expect(updated.description).toBe("Met the party at the tavern.");
	});

	it("refuses another campaign's entity and leaves it unchanged", async () => {
		const other = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const entity = await entityService.create(db, {
			campaignId: other.id,
			name: "Ismark",
			type: "npc",
			description: "Original description.",
			dmNotes: "Original notes.",
		});

		await expect(
			entityService.appendToDescription(db, campaignId, entity.id, "note"),
		).rejects.toThrow(new NotFoundError("Entity", entity.id).message);

		const after = await entityService.getById(db, other.id, entity.id);
		expect(after.description).toBe("Original description.");
		expect(after.dmNotes).toBe("Original notes.");
	});

	it("throws NotFoundError for a nonexistent entity", async () => {
		const unknownId = "00000000-0000-0000-0000-000000000000";
		await expect(
			entityService.appendToDescription(db, campaignId, unknownId, "note"),
		).rejects.toThrow(NotFoundError);
	});
});

describe("entityService.appendToDmNotes", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("appends to existing dmNotes with a separator, leaving description untouched", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Strahd",
			type: "npc",
			description: "The vampire lord of Barovia.",
			dmNotes: "Secretly seeks a new consort.",
		});

		const updated = await entityService.appendToDmNotes(
			db,
			campaignId,
			entity.id,
			"Will target Ireena first.",
		);

		expect(updated.dmNotes).toBe(
			"Secretly seeks a new consort.\n\nWill target Ireena first.",
		);
		expect(updated.description).toBe("The vampire lord of Barovia.");
	});

	it("sets dmNotes when none exists yet", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Ismark",
			type: "npc",
		});

		const updated = await entityService.appendToDmNotes(
			db,
			campaignId,
			entity.id,
			"Plans to betray the party for gold.",
		);

		expect(updated.dmNotes).toBe("Plans to betray the party for gold.");
	});

	it("refuses another campaign's entity and leaves it unchanged", async () => {
		const other = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const entity = await entityService.create(db, {
			campaignId: other.id,
			name: "Ismark",
			type: "npc",
			description: "Original description.",
			dmNotes: "Original notes.",
		});

		await expect(
			entityService.appendToDmNotes(db, campaignId, entity.id, "note"),
		).rejects.toThrow(new NotFoundError("Entity", entity.id).message);

		const after = await entityService.getById(db, other.id, entity.id);
		expect(after.description).toBe("Original description.");
		expect(after.dmNotes).toBe("Original notes.");
	});

	it("throws NotFoundError for a nonexistent entity", async () => {
		const unknownId = "00000000-0000-0000-0000-000000000000";
		await expect(
			entityService.appendToDmNotes(db, campaignId, unknownId, "note"),
		).rejects.toThrow(NotFoundError);
	});

	it("appends two dm notes across separate calls, concatenated with a blank line (T-161 exit condition)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Strahd",
			type: "npc",
		});

		await entityService.appendToDmNotes(
			db,
			campaignId,
			entity.id,
			"First note.",
		);
		const updated = await entityService.appendToDmNotes(
			db,
			campaignId,
			entity.id,
			"Second note.",
		);

		expect(updated.dmNotes).toBe("First note.\n\nSecond note.");
	});
});

describe("entityService linkedEntityId (T-171)", () => {
	// entityService.create/update open their own db.transaction() when
	// linkedEntityId is present (symmetric write) — doesn't compose with a
	// raw BEGIN/ROLLBACK wrapper (.claude/rules/backend.md "Test DB
	// pattern"), same reason createSeeded's describe block above uses this.
	let campaignId: string;

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	it("sets both sides symmetrically when creating a monster linked to an npc", async () => {
		const npc = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni",
			type: "npc",
		});
		const monster = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni (combat)",
			type: "monster",
			linkedEntityId: npc.id,
		});

		expect(monster.linkedEntityId).toBe(npc.id);
		const refetchedNpc = await entityService.getById(db, campaignId, npc.id);
		expect(refetchedNpc.linkedEntityId).toBe(monster.id);
	});

	it("throws NotFoundError creating with a linkedEntityId from a different campaign", async () => {
		const otherCampaign = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const outsider = await entityService.create(db, {
			campaignId: otherCampaign.id,
			name: "Outsider",
			type: "npc",
		});

		await expect(
			entityService.create(db, {
				campaignId,
				name: "Izek Strazni (combat)",
				type: "monster",
				linkedEntityId: outsider.id,
			}),
		).rejects.toThrow(NotFoundError);

		await deleteCampaignTree(db, otherCampaign.id);
	});

	it("sets both sides symmetrically via update, on an initially-unlinked pair", async () => {
		const npc = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni",
			type: "npc",
		});
		const monster = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni (combat)",
			type: "monster",
		});

		const updated = await entityService.update(db, {
			id: monster.id,
			campaignId,
			linkedEntityId: npc.id,
		});

		expect(updated.linkedEntityId).toBe(npc.id);
		const refetchedNpc = await entityService.getById(db, campaignId, npc.id);
		expect(refetchedNpc.linkedEntityId).toBe(monster.id);
	});

	it("clears both sides symmetrically when update sets linkedEntityId to null", async () => {
		const npc = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni",
			type: "npc",
		});
		const monster = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni (combat)",
			type: "monster",
			linkedEntityId: npc.id,
		});

		const updated = await entityService.update(db, {
			id: monster.id,
			campaignId,
			linkedEntityId: null,
		});

		expect(updated.linkedEntityId).toBeNull();
		const refetchedNpc = await entityService.getById(db, campaignId, npc.id);
		expect(refetchedNpc.linkedEntityId).toBeNull();
	});

	it("clears the old target's back-pointer when relinking to a different entity", async () => {
		const npcA = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni",
			type: "npc",
		});
		const monster = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni (combat)",
			type: "monster",
			linkedEntityId: npcA.id,
		});
		const npcB = await entityService.create(db, {
			campaignId,
			name: "Rictavio",
			type: "npc",
		});

		const updated = await entityService.update(db, {
			id: monster.id,
			campaignId,
			linkedEntityId: npcB.id,
		});

		expect(updated.linkedEntityId).toBe(npcB.id);
		const refetchedA = await entityService.getById(db, campaignId, npcA.id);
		expect(refetchedA.linkedEntityId).toBeNull();
		const refetchedB = await entityService.getById(db, campaignId, npcB.id);
		expect(refetchedB.linkedEntityId).toBe(monster.id);
	});

	it("clears the old target's back-pointer when create() links to an already-linked entity", async () => {
		const npcA = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni",
			type: "npc",
		});
		const monsterA = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni (combat)",
			type: "monster",
			linkedEntityId: npcA.id,
		});

		const monsterB = await entityService.create(db, {
			campaignId,
			name: "Rictavio's true form",
			type: "monster",
			linkedEntityId: npcA.id,
		});

		expect(monsterB.linkedEntityId).toBe(npcA.id);
		const refetchedNpcA = await entityService.getById(db, campaignId, npcA.id);
		expect(refetchedNpcA.linkedEntityId).toBe(monsterB.id);
		const refetchedMonsterA = await entityService.getById(
			db,
			campaignId,
			monsterA.id,
		);
		expect(refetchedMonsterA.linkedEntityId).toBeNull();
	});

	it("clears the third entity's back-pointer when update() relinks to an already-linked target", async () => {
		const npcA = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni",
			type: "npc",
		});
		const monsterA = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni (combat)",
			type: "monster",
			linkedEntityId: npcA.id,
		});
		const monsterUnlinked = await entityService.create(db, {
			campaignId,
			name: "Rictavio's true form",
			type: "monster",
		});

		// monsterUnlinked relinks to npcA, which is already linked to monsterA
		// — monsterA's back-pointer must be cleared, not left stale.
		const updated = await entityService.update(db, {
			id: monsterUnlinked.id,
			campaignId,
			linkedEntityId: npcA.id,
		});

		expect(updated.linkedEntityId).toBe(npcA.id);
		const refetchedNpcA = await entityService.getById(db, campaignId, npcA.id);
		expect(refetchedNpcA.linkedEntityId).toBe(monsterUnlinked.id);
		const refetchedMonsterA = await entityService.getById(
			db,
			campaignId,
			monsterA.id,
		);
		expect(refetchedMonsterA.linkedEntityId).toBeNull();
	});

	it("throws NotFoundError updating with a linkedEntityId from a different campaign", async () => {
		const otherCampaign = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const outsider = await entityService.create(db, {
			campaignId: otherCampaign.id,
			name: "Outsider",
			type: "npc",
		});
		const monster = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni (combat)",
			type: "monster",
		});

		await expect(
			entityService.update(db, {
				id: monster.id,
				campaignId,
				linkedEntityId: outsider.id,
			}),
		).rejects.toThrow(NotFoundError);

		await deleteCampaignTree(db, otherCampaign.id);
	});
});

describe("entityService.update parentEntityId (T-189)", () => {
	// update opens its own transaction, so no raw BEGIN/ROLLBACK here.
	let campaignId: string;

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	const place = (name: string, parentEntityId?: string) =>
		entityService.create(db, {
			campaignId,
			name,
			type: "location",
			parentEntityId,
		});

	const reparent = (id: string, parentEntityId: string | null) =>
		entityService.update(db, { id, campaignId, parentEntityId });

	it("sets, changes and clears the parent", async () => {
		const keep = await place("Ash Keep");
		const castle = await place("Castle Ravenloft");
		const hall = await place("Entrance Hall");

		expect((await reparent(hall.id, keep.id)).parentEntityId).toBe(keep.id);
		expect((await reparent(hall.id, castle.id)).parentEntityId).toBe(castle.id);
		expect((await reparent(hall.id, null)).parentEntityId).toBeNull();
	});

	it("leaves the children attached when their parent moves", async () => {
		const region = await place("Barovia");
		const keep = await place("Ash Keep");
		const hall = await place("Entrance Hall", keep.id);

		await reparent(keep.id, region.id);

		const child = await entityService.getById(db, campaignId, hall.id);
		expect(child.parentEntityId).toBe(keep.id);
	});

	it("rejects an entity made its own parent, whatever the id's case", async () => {
		const keep = await place("Ash Keep");

		await expect(reparent(keep.id, keep.id)).rejects.toThrow(ValidationError);
		await expect(reparent(keep.id, keep.id.toUpperCase())).rejects.toThrow(
			ValidationError,
		);
	});

	it("rejects a two-level and a three-level loop", async () => {
		const keep = await place("Ash Keep");
		const hall = await place("Entrance Hall", keep.id);
		const alcove = await place("Alcove", hall.id);

		await expect(reparent(keep.id, hall.id)).rejects.toThrow(ValidationError);
		await expect(reparent(keep.id, alcove.id)).rejects.toThrow(ValidationError);
	});

	it("does not hang on a loop already in the data", async () => {
		const a = await place("Room A");
		const b = await place("Room B", a.id);
		await db
			.update(entities)
			.set({ parentEntityId: b.id })
			.where(eq(entities.id, a.id));
		const c = await place("Room C");

		expect((await reparent(c.id, a.id)).parentEntityId).toBe(a.id);
	});

	it("throws NotFoundError for a parent from a different campaign", async () => {
		const otherCampaign = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const outsider = await entityService.create(db, {
			campaignId: otherCampaign.id,
			name: "Castle Ravenloft",
			type: "location",
		});
		const hall = await place("Entrance Hall");

		await expect(reparent(hall.id, outsider.id)).rejects.toThrow(NotFoundError);

		await deleteCampaignTree(db, otherCampaign.id);
	});

	it("sets parentEntityId and linkedEntityId in one call", async () => {
		const keep = await place("Ash Keep");
		const hall = await place("Entrance Hall");
		const warden = await place("Warden");

		const updated = await entityService.update(db, {
			id: hall.id,
			campaignId,
			parentEntityId: keep.id,
			linkedEntityId: warden.id,
		});

		expect(updated).toMatchObject({
			parentEntityId: keep.id,
			linkedEntityId: warden.id,
		});
		const partner = await entityService.getById(db, campaignId, warden.id);
		expect(partner.linkedEntityId).toBe(hall.id);
	});

	it("leaves every field as it was when the change is rejected", async () => {
		const keep = await place("Ash Keep");
		const hall = await place("Entrance Hall", keep.id);
		const warden = await place("Warden");

		await expect(
			entityService.update(db, {
				id: keep.id,
				campaignId,
				name: "Renamed",
				parentEntityId: hall.id,
				linkedEntityId: warden.id,
			}),
		).rejects.toThrow(ValidationError);

		expect(await entityService.getById(db, campaignId, keep.id)).toEqual(keep);
		expect(await entityService.getById(db, campaignId, warden.id)).toEqual(
			warden,
		);
	});

	it("accepts an update holding only parentEntityId, including null", () => {
		const ids = { campaignId, entityId: campaignId };

		for (const parentEntityId of [campaignId, null]) {
			expect(
				EntityUpdateInput.safeParse({ ...ids, parentEntityId }).success,
			).toBe(true);
		}
	});
});

describe("extractExcerpt", () => {
	it("returns the sentence containing the span when surrounded by other sentences", () => {
		const text =
			"The party entered the tavern. Mira Duskwood greeted them warmly. They ordered ale.";
		const startIndex = text.indexOf("Mira Duskwood");
		const endIndex = startIndex + "Mira Duskwood".length;

		const excerpt = extractExcerpt(text, { startIndex, endIndex });

		expect(excerpt).toBe("Mira Duskwood greeted them warmly.");
	});

	it("returns the whole text when it is a single sentence", () => {
		const text = "Mira Duskwood met the party at the gates.";
		const startIndex = text.indexOf("Mira Duskwood");
		const endIndex = startIndex + "Mira Duskwood".length;

		const excerpt = extractExcerpt(text, { startIndex, endIndex });

		expect(excerpt).toBe("Mira Duskwood met the party at the gates.");
	});
});

describe("entityService parentEntityId (T-183, G-053)", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("persists parentEntityId when creating a child with a valid parent", async () => {
		const dungeon = await entityService.create(db, {
			campaignId,
			name: "Ash Keep",
			type: "location",
		});
		const room = await entityService.create(db, {
			campaignId,
			name: "Entrance Hall",
			type: "location",
			parentEntityId: dungeon.id,
		});

		expect(room.parentEntityId).toBe(dungeon.id);
	});

	it("throws NotFoundError creating with a parentEntityId from a different campaign", async () => {
		const otherCampaign = await campaignService.create(db, {
			name: "Other Campaign",
			theme: "fantasy",
		});
		const outsideParent = await entityService.create(db, {
			campaignId: otherCampaign.id,
			name: "Castle Ravenloft",
			type: "location",
		});

		await expect(
			entityService.create(db, {
				campaignId,
				name: "Entrance Hall",
				type: "location",
				parentEntityId: outsideParent.id,
			}),
		).rejects.toThrow(NotFoundError);
	});

	it("throws NotFoundError creating with a nonexistent parentEntityId", async () => {
		await expect(
			entityService.create(db, {
				campaignId,
				name: "Entrance Hall",
				type: "location",
				parentEntityId: "00000000-0000-0000-0000-000000000000",
			}),
		).rejects.toThrow(NotFoundError);
	});

	it("createSeeded throws NotFoundError for a nonexistent parentEntityId before searching", async () => {
		const fetchFn = vi.fn();
		await expect(
			entityService.createSeeded(db, {
				campaignId,
				name: "Entrance Hall",
				type: "location",
				parentEntityId: "00000000-0000-0000-0000-000000000000",
				fetchFn,
			}),
		).rejects.toThrow(NotFoundError);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it("list scoped by parentEntityId returns only that parent's children", async () => {
		const dungeon = await entityService.create(db, {
			campaignId,
			name: "Ash Keep",
			type: "location",
		});
		const otherDungeon = await entityService.create(db, {
			campaignId,
			name: "Castle Ravenloft",
			type: "location",
		});
		const room = await entityService.create(db, {
			campaignId,
			name: "Entrance Hall",
			type: "location",
			parentEntityId: dungeon.id,
		});
		await entityService.create(db, {
			campaignId,
			name: "Great Hall",
			type: "location",
			parentEntityId: otherDungeon.id,
		});

		const results = await entityService.list(db, campaignId, undefined, false, {
			parentEntityId: dungeon.id,
		});

		expect(results).toHaveLength(1);
		expect(results[0]?.id).toBe(room.id);
	});

	it("getByName scoped to a parentEntityId returns only that parent's matching child, ignoring a same-named entity under a different parent", async () => {
		const dungeon = await entityService.create(db, {
			campaignId,
			name: "Ash Keep",
			type: "location",
		});
		const otherDungeon = await entityService.create(db, {
			campaignId,
			name: "Castle Ravenloft",
			type: "location",
		});
		const room = await entityService.create(db, {
			campaignId,
			name: "Entrance Hall",
			type: "location",
			parentEntityId: dungeon.id,
		});
		await entityService.create(db, {
			campaignId,
			name: "Entrance Hall",
			type: "location",
			parentEntityId: otherDungeon.id,
		});

		const found = await entityService.getByName(
			db,
			campaignId,
			"Entrance Hall",
			false,
			dungeon.id,
		);

		expect(found.id).toBe(room.id);
	});

	it("getByName (unscoped) throws AmbiguousEntityError when two same-named entities under two different parents tie for top fuzzy-match score", async () => {
		const dungeon = await entityService.create(db, {
			campaignId,
			name: "Ash Keep",
			type: "location",
		});
		const otherDungeon = await entityService.create(db, {
			campaignId,
			name: "Castle Ravenloft",
			type: "location",
		});
		await entityService.create(db, {
			campaignId,
			name: "Entrance Hall",
			type: "location",
			parentEntityId: dungeon.id,
		});
		await entityService.create(db, {
			campaignId,
			name: "Entrance Hall",
			type: "location",
			parentEntityId: otherDungeon.id,
		});

		await expect(
			entityService.getByName(db, campaignId, "Entrance Hall"),
		).rejects.toThrow(AmbiguousEntityError);
	});
});

describe("entityService.getByName ties (T-183 follow-up)", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	async function location(name: string, parentEntityId?: string) {
		return entityService.create(db, {
			campaignId,
			name,
			type: "location",
			parentEntityId,
		});
	}

	it("returns a row when tied entities share one parent", async () => {
		const keep = await location("Ash Keep");
		const first = await location("Entrance Hall", keep.id);
		const second = await location("Entrance Hall", keep.id);

		const found = await entityService.getByName(
			db,
			campaignId,
			"Entrance Hall",
		);

		expect([first.id, second.id]).toContain(found.id);
	});

	it("returns a row when tied entities have no parent", async () => {
		const first = await location("Entrance Hall");
		const second = await location("Entrance Hall");

		const found = await entityService.getByName(
			db,
			campaignId,
			"Entrance Hall",
		);

		expect([first.id, second.id]).toContain(found.id);
	});

	it("throws AmbiguousEntityError when a top-level entity ties with a child", async () => {
		const keep = await location("Ash Keep");
		await location("Entrance Hall");
		await location("Entrance Hall", keep.id);

		await expect(
			entityService.getByName(db, campaignId, "Entrance Hall"),
		).rejects.toThrow(AmbiguousEntityError);
	});

	it("returns the unique higher score even under a different parent", async () => {
		const keep = await location("Ash Keep");
		const other = await location("Castle Ravenloft");
		await location("Entrance Halls", other.id);
		const exact = await location("Entrance Hall", keep.id);

		const found = await entityService.getByName(
			db,
			campaignId,
			"Entrance Hall",
		);

		expect(found.id).toBe(exact.id);
	});

	describe("getByNameWithMatch (T-188)", () => {
		function lookup(name: string, exactOnly = false) {
			return entityService.getByNameWithMatch(
				db,
				campaignId,
				name,
				false,
				undefined,
				exactOnly,
			);
		}

		it("reports an exact match with score 1", async () => {
			const keep = await location("Ash Keep");

			const found = await lookup("Ash Keep");

			expect(found).toMatchObject({
				entity: { id: keep.id },
				match: "exact",
				score: 1,
			});
		});

		it("reports a fuzzy match with a score below 1", async () => {
			const keep = await location("Ash Keep");

			const found = await lookup("Ash Keep — Caldera Heat");

			expect(found.entity.id).toBe(keep.id);
			expect(found.match).toBe("fuzzy");
			expect(found.score).toBeLessThan(1);
		});

		it("ignores case and outer spaces, still scoring 1", async () => {
			await location("Ash Keep");

			const found = await lookup("  ash keep ");

			expect(found).toMatchObject({ match: "exact", score: 1 });
		});

		// "Bananana" has the same trigram set as "Banana", so it also scores 1.
		it("picks the exact name over a fuzzy row that scores as high", async () => {
			const keep = await location("Ash Keep");
			await location("Bananana", keep.id);
			const exact = await location("Banana");

			const found = await lookup("Banana");

			expect(found).toMatchObject({
				entity: { id: exact.id },
				match: "exact",
			});
		});

		it("throws NotFoundError for a fuzzy-only match when exactOnly", async () => {
			await location("Ash Keep");

			await expect(lookup("Ash Keep — Caldera Heat", true)).rejects.toThrow(
				NotFoundError,
			);
		});

		it("throws NotFoundError, not AmbiguousEntityError, for tied fuzzy rows when exactOnly", async () => {
			const keep = await location("Ash Keep");
			await location("Entrance Hall");
			await location("Entrance Hall", keep.id);

			await expect(lookup("Entrance Halls", true)).rejects.toThrow(
				NotFoundError,
			);
		});

		it("throws AmbiguousEntityError for two exact rows under different parents", async () => {
			const keep = await location("Ash Keep");
			await location("Entrance Hall");
			await location("Entrance Hall", keep.id);

			await expect(lookup("entrance hall", true)).rejects.toThrow(
				AmbiguousEntityError,
			);
		});
	});
});

describe("entityService.detectCandidates", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	it("returns a candidate matching the structured-extraction client's mocked response", async () => {
		const text = "The party met Vespera Nightveil at the gates.";
		const startIndex = text.indexOf("Vespera Nightveil");
		const endIndex = startIndex + "Vespera Nightveil".length;
		const llmService = createMockLlmService([
			{
				name: "Vespera Nightveil",
				entityType: "npc",
				description: "Vespera Nightveil, met at the gates.",
				startIndex,
				endIndex,
			},
		]);

		const candidates = await entityService.detectCandidates(db, {
			campaignId,
			text,
			llmService,
		});

		expect(candidates).toEqual([
			{
				name: "Vespera Nightveil",
				entityType: "npc",
				description: "Vespera Nightveil, met at the gates.",
				startIndex,
				endIndex,
			},
		]);
		expect(llmService.callClaudeStructured).toHaveBeenCalledTimes(1);
	});

	it("names every entity type in the extraction prompt's prose list (T-190)", async () => {
		// A Record, so a new entity type fails typecheck until it is named here.
		const proseNames: Record<EntityType, string> = {
			npc: "NPC",
			location: "location",
			faction: "faction",
			item: "item",
			arc: "story arc",
			pc: "player character",
			monster: "monster",
			rule: "campaign rule",
		};
		const llmService = createMockLlmService([]);

		await entityService.detectCandidates(db, {
			campaignId,
			text: "The caldera shimmers.",
			llmService,
		});

		const sent = JSON.stringify(
			vi.mocked(llmService.callClaudeStructured).mock.calls[0],
		);
		// The parenthesised list only: the prompt also interpolates ENTITY_TYPES.
		const prose = sent.match(/new named entity \(([^)]*)\)/)?.[1] ?? "";
		for (const name of Object.values(proseNames)) {
			expect(prose).toContain(name);
		}
	});

	it("falls back to entityType 'unclassified' when the client returns a type outside ENTITY_TYPES", async () => {
		const text = "A stranger passed through.";
		const llmService = createMockLlmService([
			{
				name: "A stranger",
				entityType: "not-a-real-type",
				description: "An unidentifiable figure.",
				startIndex: 0,
				endIndex: 11,
			},
		]);

		const candidates = await entityService.detectCandidates(db, {
			campaignId,
			text,
			llmService,
		});

		expect(candidates[0]?.entityType).toBe("unclassified");
	});

	it("returns zero candidates when every proposed span is already covered by detectSpans", async () => {
		await insertEntity(campaignId, "Strahd", "npc");
		const text = "Strahd rules from the castle.";
		const startIndex = text.indexOf("Strahd");
		const endIndex = startIndex + "Strahd".length;
		const llmService = createMockLlmService([
			{
				name: "Strahd",
				entityType: "npc",
				description: "Strahd rules from the castle.",
				startIndex,
				endIndex,
			},
		]);

		const candidates = await entityService.detectCandidates(db, {
			campaignId,
			text,
			llmService,
		});
		expect(candidates).toEqual([]);
	});

	it("collapses repeated mentions of the same new name into a single candidate", async () => {
		const text =
			"The party met Vespera Nightveil at dawn. Later, Vespera Nightveil wielded a dagger.";
		const firstIndex = text.indexOf("Vespera Nightveil");
		const secondIndex = text.indexOf(
			"Vespera Nightveil",
			firstIndex + "Vespera Nightveil".length,
		);
		const llmService = createMockLlmService([
			{
				name: "Vespera Nightveil",
				entityType: "npc",
				description: "First mention.",
				startIndex: firstIndex,
				endIndex: firstIndex + "Vespera Nightveil".length,
			},
			{
				name: "Vespera Nightveil",
				entityType: "npc",
				description: "Second mention.",
				startIndex: secondIndex,
				endIndex: secondIndex + "Vespera Nightveil".length,
			},
		]);

		const candidates = await entityService.detectCandidates(db, {
			campaignId,
			text,
			llmService,
		});

		const matches = candidates.filter((c) => c.name === "Vespera Nightveil");
		expect(matches).toHaveLength(1);
		expect(matches[0]?.startIndex).toBe(firstIndex);
	});

	it("returns an empty list for blank text without calling the structured-extraction client", async () => {
		const llmService = createMockLlmService([]);
		const candidates = await entityService.detectCandidates(db, {
			campaignId,
			text: "   ",
			llmService,
		});
		expect(candidates).toEqual([]);
		expect(llmService.callClaudeStructured).not.toHaveBeenCalled();
	});
});

describe("entityService.findByNameAndType (T-174)", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const campaign = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	async function monster(name: string) {
		return entityService.create(db, { campaignId, name, type: "monster" });
	}

	it.each([
		["Goblin", "  GOBLIN "],
		["Goblin", "goblins"],
		["Goblins", "goblin"],
		["Wolf", "wolves"],
		["Harpy", "harpies"],
		["Witch", "witches"],
		["Goblin Boss", "goblin   bosses"],
	])("matches %s from %j", async (stored, requested) => {
		const entity = await monster(stored);
		const found = await entityService.findByNameAndType(
			db,
			campaignId,
			requested,
			"monster",
		);
		expect(found?.id).toBe(entity.id);
	});

	it.each([
		["Goblin", "hobgoblin"],
		["Goblin", "goblin boss"],
		["Goblin", "Goblinn"],
		["Wolf", "werewolf"],
	])("does not match %s from %j", async (stored, requested) => {
		await monster(stored);
		await expect(
			entityService.findByNameAndType(db, campaignId, requested, "monster"),
		).resolves.toBeNull();
	});

	it("returns null instead of throwing when the only name match has another type", async () => {
		await entityService.create(db, {
			campaignId,
			name: "Goblin",
			type: "npc",
		});
		await expect(
			entityService.findByNameAndType(db, campaignId, "Goblin", "monster"),
		).resolves.toBeNull();
	});
});

describe("entityService.extractEncounterCreatures (T-174)", () => {
	it("returns the structured creature list from the LLM response", async () => {
		const callClaudeStructured = vi.fn().mockResolvedValue({
			data: { creatures: [{ creatureName: "goblin", count: 3 }] },
			usage: { inputTokens: 0, outputTokens: 0 },
		});
		const creatures = await entityService.extractEncounterCreatures(
			"three goblins",
			{ callClaudeStructured },
		);
		expect(creatures).toEqual([{ creatureName: "goblin", count: 3 }]);
		expect(callClaudeStructured.mock.calls[0]?.[0].prompt).toContain(
			"three goblins",
		);
	});

	it.each([
		["a blank name", { creatures: [{ creatureName: "  ", count: 2 }] }],
		["a zero count", { creatures: [{ creatureName: "ogre", count: 0 }] }],
		["a missing creature list", {}],
	])("throws ValidationError on model output with %s", async (_label, data) => {
		const callClaudeStructured = vi.fn().mockResolvedValue({
			data,
			usage: { inputTokens: 0, outputTokens: 0 },
		});
		await expect(
			entityService.extractEncounterCreatures("x", { callClaudeStructured }),
		).rejects.toThrow(ValidationError);
	});

	it("skips the LLM call for a blank description", async () => {
		const callClaudeStructured = vi.fn();
		await expect(
			entityService.extractEncounterCreatures("   ", { callClaudeStructured }),
		).resolves.toEqual([]);
		expect(callClaudeStructured).not.toHaveBeenCalled();
	});
});

// Closing a stint opens a db.transaction(), so this suite cleans up explicitly
// instead of using the outer BEGIN/ROLLBACK above.
describe("entityService.archive and the party", () => {
	let campaignId: string;

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Archive Party Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	async function partyPc(joinedOn: string) {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Aria",
			type: "pc",
		});
		await partyService.join(db, {
			campaignId,
			entityId: entity.id,
			joinedOn,
		});
		return { campaignId, entityId: entity.id };
	}

	it("closes the open stint today with reason 'archived', and unarchive leaves it closed", async () => {
		const ids = await partyPc("2026-01-01");

		await entityService.archive(db, campaignId, ids.entityId);
		await entityService.unarchive(db, campaignId, ids.entityId);

		expect(await partyService.history(db, ids)).toMatchObject([
			{ leftOn: new Date().toISOString().slice(0, 10), leftReason: "archived" },
		]);
	});

	it("closes a stint that starts in the future on its joinedOn", async () => {
		const ids = await partyPc("2999-01-01");

		await entityService.archive(db, campaignId, ids.entityId);

		expect(await partyService.history(db, ids)).toMatchObject([
			{ leftOn: "2999-01-01", leftReason: "archived" },
		]);
	});

	it("keeps the stint open when the surrounding transaction rolls back", async () => {
		const ids = await partyPc("2026-01-01");

		await expect(
			db.transaction(async (tx) => {
				await entityService.archive(tx, campaignId, ids.entityId);
				throw new Error("abort");
			}),
		).rejects.toThrow("abort");

		expect(await partyService.history(db, ids)).toMatchObject([
			{ leftOn: null },
		]);
	});
});
