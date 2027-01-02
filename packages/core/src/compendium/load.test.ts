import type { RuleEntryInput } from "@questlog/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
	campaigns,
	chunks,
	entities,
	ruleEntries,
	ruleEntryLinks,
	ruleSets,
} from "../db/schema/index.js";
import { createScratchTestDb } from "../db/scratch-test-db.js";
import { basisVector } from "../db/test-helpers.js";
import { contextService } from "../services/context.service.js";
import { entityService } from "../services/entity.service.js";
import { ruleLibraryService } from "../services/rule-library.service.js";
import { loadCompendium } from "./load.js";

// Lets a test change what the source holds.
const source = vi.hoisted(() => ({
	edit: (entries: RuleEntryInput[]) => entries,
}));
vi.mock("./srd-5.1.js", async (importOriginal) => {
	const original = await importOriginal<typeof import("./srd-5.1.js")>();
	return {
		...original,
		parseSrd: () => {
			const { entries, links } = original.parseSrd();
			return { entries: source.edit(entries), links };
		},
	};
});

const TOTAL = 584;

/** Answers every text with the same vector, and records what was sent. */
function fakeVoyage(failOnCall?: number) {
	const sent: string[][] = [];
	const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
		const { input } = JSON.parse(String(init?.body)) as { input: string[] };
		if (sent.length + 1 === failOnCall) {
			return new Response("rate limited", { status: 429 });
		}
		sent.push(input);
		return Response.json({
			data: input.map((_, index) => ({ index, embedding: basisVector(0) })),
		});
	});
	return { fetchFn: fetchFn as unknown as typeof fetch, sent, calls: fetchFn };
}

type Scratch = Awaited<ReturnType<typeof createScratchTestDb>>;

describe("loadCompendium", () => {
	let scratch: Scratch;
	let db: Scratch["db"];
	let output: string[];

	beforeAll(async () => {
		scratch = await createScratchTestDb();
		db = scratch.db;
		vi.stubEnv("VOYAGE_API_KEY", "");
		vi.spyOn(console, "log").mockImplementation((line) => {
			output.push(String(line));
		});
	}, 60_000);

	afterAll(async () => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
		await scratch.drop();
	});

	const load = async (fetchFn?: typeof fetch) => {
		output = [];
		await loadCompendium(db, { fetchFn });
		return output.join("\n");
	};

	const snapshot = async () => ({
		sets: await db.select().from(ruleSets).orderBy(ruleSets.key),
		entries: await db.select().from(ruleEntries).orderBy(ruleEntries.id),
		links: await db
			.select()
			.from(ruleEntryLinks)
			.orderBy(ruleEntryLinks.fromEntryId, ruleEntryLinks.toEntryId),
	});

	const byKey = async (key: string) => {
		const [row] = await db
			.select()
			.from(ruleEntries)
			.where(eq(ruleEntries.key, key));
		if (!row) throw new Error(`No entry ${key}`);
		return row;
	};

	// The tests below share the database and run in order.

	it("leaves lore retrieval and entity detection as they were", async () => {
		const [campaign] = await db
			.insert(campaigns)
			.values({ name: "Fixture", theme: "fantasy" })
			.returning();
		const campaignId = campaign?.id as string;
		await db.insert(entities).values([
			{ campaignId, name: "Light", type: "NPC", summary: "A scout." },
			{ campaignId, name: "Guard", type: "faction", summary: "Veterans." },
		]);
		await db.insert(chunks).values({
			campaignId,
			content: "The Old Guard sleep beside the light.",
			embedding: basisVector(0),
		});
		const note = "light, sleep and guard";
		const read = async () => ({
			context: await contextService.assemble(db, {
				campaignId,
				query: note,
				fetchFn: fakeVoyage().fetchFn,
			}),
			spans: await entityService.detectSpans(db, { campaignId, text: note }),
		});
		const before = await read();
		expect(before.context.citations).toHaveLength(1);
		expect(before.spans.length).toBeGreaterThan(0);

		await load(fakeVoyage().fetchFn);

		expect(await read()).toEqual(before);
		await db.delete(ruleEntryLinks);
		await db.delete(ruleEntries);
		await db.delete(ruleSets).where(eq(ruleSets.key, "srd-5.1"));
	}, 60_000);

	it("saves every entry without a key and says how many have no index", async () => {
		const message = await load();

		expect(message).toContain(
			`${TOTAL} entries saved without an index: VOYAGE_API_KEY is not set`,
		);
		const { entries } = await snapshot();
		expect(entries).toHaveLength(TOTAL);
		expect(entries.filter((row) => row.embedding)).toEqual([]);
	}, 60_000);

	it("carries on where a failed run stopped", async () => {
		const first = fakeVoyage(2);
		await expect(load(first.fetchFn)).rejects.toThrow(/429/);
		expect(first.sent.flat()).toHaveLength(128);

		const next = fakeVoyage();
		const message = await load(next.fetchFn);

		expect(next.sent.flat()).toHaveLength(TOTAL - 128);
		expect(message).toContain(`Indexed ${TOTAL - 128}`);
	}, 60_000);

	it("stores the set, the counts and the links", async () => {
		const message = await load(fakeVoyage().fetchFn);

		expect(message).toContain("250 rule, 15 condition, 319 spell");
		const { sets, entries } = await snapshot();
		const set = sets.find((row) => row.key === "srd-5.1");
		expect(set).toMatchObject({
			name: "D&D 5e (2014), SRD 5.1",
			kind: "built_in",
			creditText: expect.stringContaining("System Reference Document 5.1"),
		});
		expect(entries.filter((row) => row.kind === "condition")).toHaveLength(15);
		expect(entries.filter((row) => row.kind === "spell")).toHaveLength(319);
		const grappling = await byKey("rule:melee-attacks/grappling");
		const { to } = await ruleLibraryService.getLinks(db, grappling.id);
		expect(to).toContain((await byKey("condition:grappled")).id);
	}, 60_000);

	it("changes no row and makes no call the second time", async () => {
		const before = await snapshot();
		const voyage = fakeVoyage();

		const message = await load(voyage.fetchFn);

		expect(await snapshot()).toEqual(before);
		expect(voyage.calls).not.toHaveBeenCalled();
		expect(message).toContain(
			`Added 0, changed 0, archived 0, unchanged ${TOTAL}`,
		);
	}, 60_000);

	it("indexes only a changed entry again, under the same id", async () => {
		const before = await byKey("spell:sleep");
		source.edit = (entries) =>
			entries.map((entry) =>
				entry.key === "spell:sleep"
					? { ...entry, text: "New text.", contentHash: "new" }
					: entry,
			);
		const voyage = fakeVoyage();

		const message = await load(voyage.fetchFn);

		expect(voyage.sent).toEqual([["Sleep\n\nNew text."]]);
		expect(await byKey("spell:sleep")).toMatchObject({
			id: before.id,
			text: "New text.",
			embedding: basisVector(0),
		});
		expect(message).toContain("changed 1,");
	}, 60_000);

	it("archives an entry that left the source, and brings it back", async () => {
		source.edit = (entries) =>
			entries.filter((entry) => entry.key !== "condition:grappled");

		expect(await load(fakeVoyage().fetchFn)).toContain("archived 1,");
		const archived = await byKey("condition:grappled");
		expect(archived.status).toBe("archived");
		const grappling = await byKey("rule:melee-attacks/grappling");
		expect(
			(await ruleLibraryService.getLinks(db, grappling.id)).to,
		).not.toContain(archived.id);
		expect(await load(fakeVoyage().fetchFn)).toContain("archived 0,");

		source.edit = (entries) => entries;
		await load(fakeVoyage().fetchFn);

		expect(await byKey("condition:grappled")).toMatchObject({
			id: archived.id,
			status: "active",
		});
		expect((await ruleLibraryService.getLinks(db, grappling.id)).to).toContain(
			archived.id,
		);
	}, 60_000);

	it("indexes an entry of another set, with its other names", async () => {
		const set = await ruleLibraryService.getOrCreateRuleSet(db, {
			key: "other",
			name: "Other",
			kind: "uploaded",
		});
		await ruleLibraryService.upsertEntries(db, set.id, [
			{
				kind: "item",
				key: "item:rope",
				name: "Rope",
				otherNames: ["Hempen rope"],
				text: "Fifty feet.",
				contentHash: "hash-1",
			},
		]);
		const voyage = fakeVoyage();

		await load(voyage.fetchFn);

		expect(voyage.sent).toEqual([["Rope, Hempen rope\n\nFifty feet."]]);
		expect((await byKey("item:rope")).status).toBe("active");
	}, 60_000);

	it("fails when an answer is missing a text", async () => {
		await db
			.update(ruleEntries)
			.set({ embedding: null })
			.where(eq(ruleEntries.key, "item:rope"));
		const fetchFn = vi.fn(async () => Response.json({ data: [] }));

		await expect(load(fetchFn as unknown as typeof fetch)).rejects.toThrow(
			/Rope/,
		);
		expect((await byKey("item:rope")).embedding).toBeNull();
	}, 60_000);
});
