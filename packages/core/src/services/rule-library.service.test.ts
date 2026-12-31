import { eq, inArray, or } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { ruleEntries, ruleEntryLinks, ruleSets } from "../db/schema/index.js";
import { basisVector, createTestDb } from "../db/test-helpers.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { ruleLibraryService } from "./rule-library.service.js";

const { db, close } = createTestDb();
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type Entry = Parameters<typeof ruleLibraryService.upsertEntries>[2][number];

function entry(key: string, overrides: Partial<Entry> = {}): Entry {
	return {
		kind: "rule",
		key,
		name: key,
		text: "Some text.",
		contentHash: "hash-1",
		...overrides,
	} as Entry;
}

afterAll(async () => {
	await close();
});

describe("ruleLibraryService", () => {
	let setKey: string;
	let setId: string;

	beforeEach(async () => {
		setKey = `test-${crypto.randomUUID()}`;
		const set = await ruleLibraryService.getOrCreateRuleSet(db, {
			key: setKey,
			name: "Test Set",
			kind: "uploaded",
		});
		setId = set.id;
	});

	afterEach(async () => {
		const ids = (
			await db
				.select({ id: ruleEntries.id })
				.from(ruleEntries)
				.where(eq(ruleEntries.ruleSetId, setId))
		).map((row) => row.id);
		if (ids.length > 0) {
			await db
				.delete(ruleEntryLinks)
				.where(
					or(
						inArray(ruleEntryLinks.fromEntryId, ids),
						inArray(ruleEntryLinks.toEntryId, ids),
					),
				);
			await db.delete(ruleEntries).where(inArray(ruleEntries.id, ids));
		}
		await db.delete(ruleSets).where(eq(ruleSets.id, setId));
	});

	const upsert = (entries: Entry[]) =>
		ruleLibraryService.upsertEntries(db, setId, entries);

	const storedEntries = () =>
		db.select().from(ruleEntries).where(eq(ruleEntries.ruleSetId, setId));

	it("getOrCreateRuleSet returns the existing set unchanged", async () => {
		const again = await ruleLibraryService.getOrCreateRuleSet(db, {
			key: setKey,
			name: "Another Name",
			kind: "built_in",
		});

		expect(again).toMatchObject({
			id: setId,
			name: "Test Set",
			kind: "uploaded",
			status: "active",
		});
	});

	it("getEntryById returns the entry, and NotFoundError when missing", async () => {
		const [saved] = await upsert([entry("grapple")]);

		await expect(
			ruleLibraryService.getEntryById(db, saved?.id as string),
		).resolves.toEqual(saved);
		await expect(
			ruleLibraryService.getEntryById(db, UNKNOWN_ID),
		).rejects.toThrow(NotFoundError);
	});

	it("upserting a key twice leaves one row with the same id and the newer text", async () => {
		const [before] = await upsert([entry("grapple")]);
		await db
			.update(ruleEntries)
			.set({ status: "archived" })
			.where(eq(ruleEntries.id, before?.id as string));
		const [after] = await upsert([
			entry("grapple", { text: "Newer text.", contentHash: "hash-2" }),
		]);

		expect(after).toMatchObject({
			id: before?.id,
			createdAt: before?.createdAt,
			text: "Newer text.",
			status: "active",
		});
		expect(after?.updatedAt.getTime()).toBeGreaterThan(
			before?.updatedAt.getTime() as number,
		);
		await expect(storedEntries()).resolves.toHaveLength(1);
	});

	it("saves two entries with the same name and different keys", async () => {
		await upsert([
			entry("potion-of-healing", { name: "Potion of Healing", kind: "item" }),
			entry("potion-of-healing-2", { name: "Potion of Healing", kind: "item" }),
		]);

		await expect(storedEntries()).resolves.toHaveLength(2);
	});

	it("saves more entries than fit in one group", async () => {
		const rows = await upsert(
			Array.from({ length: 501 }, (_, i) => entry(`rule-${i}`)),
		);

		expect(rows).toHaveLength(501);
		await expect(storedEntries()).resolves.toHaveLength(501);
	});

	it("reads a monster back unchanged", async () => {
		const fields = {
			armorClass: 17,
			hitPoints: 135,
			speed: { walk: 10, swim: 40 },
			reactions: [{ name: "Parry", description: "Adds 3 to AC." }],
			legendaryActions: [{ name: "Detect", description: "Looks around." }],
			damageVulnerabilities: ["fire"],
			conditionImmunities: ["frightened"],
		};
		const [saved] = await upsert([
			entry("aboleth", { kind: "monster", fields }),
		]);

		const read = await ruleLibraryService.getEntryById(db, saved?.id as string);

		expect(read.fields).toEqual(fields);
		expect(read.otherNames).toEqual([]);
	});

	it.each([
		["a wrong type", { level: "three" }],
		["an unknown field", { levle: 3 }],
	])("refuses a spell with %s and writes nothing", async (_label, fields) => {
		const call = upsert([
			entry("light", { kind: "spell", fields: { level: 0 } }),
			entry("fireball", { kind: "spell", fields } as Partial<Entry>),
		]);

		await expect(call).rejects.toThrow(ValidationError);
		await expect(call).rejects.toThrow(/fireball/);
		await expect(storedEntries()).resolves.toEqual([]);
	});

	it("refuses a repeated key in one call", async () => {
		await expect(
			upsert([entry("sleep"), entry("guard"), entry("sleep")]),
		).rejects.toThrow(/sleep/);
		await expect(storedEntries()).resolves.toEqual([]);
	});

	it("keeps the embedding for an unchanged hash and clears it for a changed one", async () => {
		const [saved] = await upsert([entry("grapple")]);
		await db
			.update(ruleEntries)
			.set({ embedding: basisVector(0) })
			.where(eq(ruleEntries.id, saved?.id as string));

		const [unchanged] = await upsert([entry("grapple")]);
		expect(unchanged?.embedding).toEqual(basisVector(0));

		await upsert([entry("grapple", { contentHash: "hash-2" })]);
		const [changed] = await storedEntries();
		expect(changed?.embedding).toBeNull();
	});

	it("reads links from both ends and replaces them when set again", async () => {
		const [a, b, c] = (await upsert([entry("a"), entry("b"), entry("c")])).map(
			(row) => row.id,
		) as [string, string, string];

		await ruleLibraryService.setLinks(db, a, [b, b]);
		await expect(ruleLibraryService.getLinks(db, a)).resolves.toEqual({
			to: [b],
			from: [],
		});
		await expect(ruleLibraryService.getLinks(db, b)).resolves.toEqual({
			to: [],
			from: [a],
		});

		await ruleLibraryService.setLinks(db, a, [c]);
		await expect(ruleLibraryService.getLinks(db, a)).resolves.toEqual({
			to: [c],
			from: [],
		});
		await expect(ruleLibraryService.getLinks(db, b)).resolves.toEqual({
			to: [],
			from: [],
		});

		await ruleLibraryService.setLinks(db, a, []);
		await expect(ruleLibraryService.getLinks(db, c)).resolves.toEqual({
			to: [],
			from: [],
		});
	});
});
